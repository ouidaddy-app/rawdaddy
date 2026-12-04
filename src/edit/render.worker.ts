/// <reference lib="webworker" />
/** Renders an edit's colour and effects on pixels, off the main thread. Geometry is drawn before. */
import { applyLut } from "../engine/lut";
import { bakeLut, colorKey } from "./color";
import type { EditParams } from "./model";
import { applySpatial, type At } from "./spatial";
import { applyMotion, hasMotion } from "./motion";
import { compose } from "./compose";
import { rawBase, type RawTone } from "../raw/tone";
import { denoise, hasNr, measureNoise, nrKey, type NoiseLevels, type Nr } from "../raw/denoise";
import { applyRanges, frameAspect, hasEffect, localParams, maskWeights, type Mask } from "./masks";

/** A saved LUT laid over the edit's colour. */
export interface ExtLut {
  key: string;
  lut: Float32Array;
  n: number;
  amount: number;
}
export type RenderRequest =
  | { id: number; kind: "pixels"; rgba: Uint8ClampedArray; width: number; height: number; params: EditParams; lutSize?: number; ext?: ExtLut | null; masks?: Mask[]; at?: At }
  | { id: number; kind: "lut"; params: EditParams; lutSize: number; ext?: ExtLut | null }
  /** keep a RAW photo's linear data here, so tone changes don't move it again */
  | { id: number; kind: "rawSet"; key: string; lin: Uint16Array; width: number; height: number; scale: number }
  | { id: number; kind: "rawBase"; key: string; tone: RawTone }
  /** noise reduction on linear data (exports and the loupe); the array is moved in and back */
  | { id: number; kind: "denoise"; lin: Uint16Array; width: number; height: number; nr: Nr; scale: number; levels?: NoiseLevels };
export type RenderResponse =
  | { id: number; ok: true; rgba?: Uint8ClampedArray; lut?: Float32Array; lin?: Uint16Array }
  | { id: number; ok: false; error: string };

// a few baked LUTs: the photo's own and one per mask, reused while only other things change
const cache = new Map<string, Float32Array>();
function lutFor(p: EditParams, n: number, ext?: ExtLut | null) {
  const key = `${n}|` + colorKey(p) + (ext ? `|${ext.key}|${ext.amount}` : "");
  let lut = cache.get(key);
  if (!lut) {
    lut = compose(bakeLut(p, n), n, ext);
    if (cache.size > 12) cache.delete(cache.keys().next().value!);
    cache.set(key, lut);
  }
  return lut;
}

/** Blend each mask's local look into px, by its weight, reading colour from the untouched src. */
export function applyMasks(px: Uint8ClampedArray, src: Uint8ClampedArray, width: number, height: number, p: EditParams, masks: Mask[], n: number, ext?: ExtLut | null) {
  const aspect = frameAspect(width, height, p.crop);
  const m1 = n - 1, sR = n * n * 3, sG = n * 3, sB = 3;
  for (const m of masks) {
    if (!hasEffect(m)) continue;
    const L = lutFor(localParams(p, m.adj), n, ext);
    const w = maskWeights(m, width, height, p.crop, aspect);
    applyRanges(w, src, m);
    for (let i = 0, j = 0; j < w.length; i += 4, j++) {
      const k = w[j];
      if (k < 0.002) continue;
      const r = (src[i] / 255) * m1, g = (src[i + 1] / 255) * m1, b = (src[i + 2] / 255) * m1;
      const r0 = Math.min(Math.floor(r), m1 - 1), g0 = Math.min(Math.floor(g), m1 - 1), b0 = Math.min(Math.floor(b), m1 - 1);
      const fr = r - r0, fg = g - g0, fb = b - b0;
      const base = r0 * sR + g0 * sG + b0 * sB;
      for (let c = 0; c < 3; c++) {
        const o = base + c;
        const v =
          (L[o] * (1 - fr) + L[o + sR] * fr) * (1 - fg) * (1 - fb) +
          (L[o + sG] * (1 - fr) + L[o + sR + sG] * fr) * fg * (1 - fb) +
          (L[o + sB] * (1 - fr) + L[o + sR + sB] * fr) * (1 - fg) * fb +
          (L[o + sG + sB] * (1 - fr) + L[o + sR + sG + sB] * fr) * fg * fb;
        px[i + c] = px[i + c] + (v * 255 - px[i + c]) * k;
      }
    }
  }
}

/* ---------- motion blur, first (on the picture as drawn), kept while only colour changes ---------- */

let motionCache: { key: string; rgba: Uint8ClampedArray } | null = null;
/** A quick fingerprint of a picture: its size and a sample of its bytes. */
function fingerprint(px: Uint8ClampedArray): string {
  let h = 2166136261 >>> 0;
  const step = Math.max(1, Math.floor(px.length / 60000)) | 1;
  for (let i = 0; i < px.length; i += step) h = Math.imul(h ^ px[i], 16777619) >>> 0;
  return `${px.length}:${h}`;
}
/**
 * Motion blur in place, limited by its mask when it names one (a missing mask means no blur, so a
 * preset or paste that lost its mask doesn't blur a whole photo by surprise).
 */
export function blurMotion(px: Uint8ClampedArray, width: number, height: number, p: EditParams, masks: Mask[], at?: At) {
  const mo = p.motion;
  if (!hasMotion(mo)) return;
  const mask = mo.mask ? masks.find((x) => x.id === mo.mask) : null;
  if (mo.mask && !mask) return;
  const key = [fingerprint(px), width, height, JSON.stringify(mo), mask ? JSON.stringify(mask) : "", JSON.stringify(p.crop), at ? `${at.ox},${at.oy},${at.fullW},${at.fullH}` : ""].join("|");
  if (motionCache?.key === key && motionCache.rgba.length === px.length) {
    px.set(motionCache.rgba);
    return;
  }
  let weights: Float32Array | null = null;
  if (mask) {
    weights = maskWeights({ ...mask, on: true }, width, height, p.crop, frameAspect(width, height, p.crop));
    applyRanges(weights, px, mask);
    if (mo.outside) for (let i = 0; i < weights.length; i++) weights[i] = 1 - weights[i];
  }
  applyMotion(px, width, height, mo, weights, at);
  motionCache = { key, rgba: px.slice() };
}

// the preview's linear data, its measured noise and its noise-reduced copy for the current setting
const raws = new Map<string, { lin: Uint16Array; width: number; height: number; scale: number; levels?: NoiseLevels; clean?: { key: string; lin: Uint16Array } }>();

/** A RAW preview's linear data with its noise reduction (computed once per setting). */
export function cleanLinear(r: { lin: Uint16Array; width: number; height: number; scale: number; levels?: NoiseLevels; clean?: { key: string; lin: Uint16Array } }, nr: Nr): Uint16Array {
  if (!hasNr(nr)) return r.lin;
  const key = nrKey(nr);
  if (r.clean?.key !== key) {
    r.levels ??= measureNoise(r.lin, r.width, r.height, r.scale);
    r.clean = { key, lin: denoise(r.lin, r.width, r.height, nr, r.scale, r.levels) };
  }
  return r.clean.lin;
}

if (typeof WorkerGlobalScope !== "undefined") self.onmessage = (e: MessageEvent<RenderRequest>) => {
  const m = e.data;
  const post = (r: RenderResponse, t: Transferable[] = []) => (self as unknown as Worker).postMessage(r, t);
  try {
    if (m.kind === "rawSet") {
      raws.delete(m.key);
      if (raws.size >= 2) raws.delete(raws.keys().next().value!);
      raws.set(m.key, { lin: m.lin, width: m.width, height: m.height, scale: m.scale });
      post({ id: m.id, ok: true });
      return;
    }
    if (m.kind === "rawBase") {
      const r = raws.get(m.key);
      if (!r) throw new Error("raw data missing");
      const rgba = rawBase(cleanLinear(r, m.tone), r.width, r.height, m.tone, r.scale) as Uint8ClampedArray;
      post({ id: m.id, ok: true, rgba }, [rgba.buffer]);
      return;
    }
    if (m.kind === "denoise") {
      const lin = denoise(m.lin, m.width, m.height, m.nr, m.scale, m.levels);
      post({ id: m.id, ok: true, lin }, [lin.buffer]);
      return;
    }
    if (m.kind === "lut") {
      const lut = compose(bakeLut(m.params, m.lutSize), m.lutSize, m.ext);
      post({ id: m.id, ok: true, lut }, [lut.buffer]);
      return;
    }
    blurMotion(m.rgba, m.width, m.height, m.params, m.masks ?? [], m.at);
    const n = m.lutSize ?? 33;
    const lut = lutFor(m.params, n, m.ext);
    const active = (m.masks ?? []).filter(hasEffect);
    const src = active.length ? m.rgba.slice() : null;
    applyLut(m.rgba, lut, n);
    if (src) applyMasks(m.rgba, src, m.width, m.height, m.params, active, n, m.ext);
    applySpatial(m.rgba, m.width, m.height, m.params, m.at);
    post({ id: m.id, ok: true, rgba: m.rgba }, [m.rgba.buffer]);
  } catch (err) {
    post({ id: m.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
