/**
 * The page side of rendering: draws geometry on a canvas, then hands the pixels to the worker for
 * colour and effects. Previews are "latest wins": while one renders, only the newest request waits.
 */
import { applyLut } from "../engine/lut";
import { bakeLut } from "./color";
import { drawGeometry, outputSize, type Part } from "./geometry";
import type { EditParams } from "./model";
import { blurMotion, cleanLinear, type ExtLut, type RenderRequest, type RenderResponse } from "./render.worker";
import { compose } from "./compose";
import { applySpatial } from "./spatial";
import { motionReach } from "./motion";
import { hasEffect, type Mask } from "./masks";
import { rawBase, type RawTone } from "../raw/tone";
import { denoise, hasNr, type NoiseLevels, type Nr } from "../raw/denoise";

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { ok: (r: RenderResponse & { ok: true }) => void; bad: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (worker) return worker;
  try {
    worker = new Worker(new URL("./render.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<RenderResponse>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.ok(e.data);
      else p.bad(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.bad(new Error(e.message || "The processing worker crashed."));
      pending.clear();
      worker = null;
    };
  } catch {
    worker = null;
  }
  return worker;
}

type Req = Omit<Extract<RenderRequest, { kind: "pixels" }>, "id">;
function run(req: Req): Promise<Uint8ClampedArray> {
  const w = getWorker();
  if (!w) {
    // no worker (very old browser): same maths on this thread
    const lut = compose(bakeLut(req.params, req.lutSize ?? 33), req.lutSize ?? 33, req.ext);
    if (req.masks?.some(hasEffect)) throw new Error("This browser can't run masks: it has no background workers.");
    blurMotion(req.rgba, req.width, req.height, req.params, req.masks ?? [], req.at);
    applyLut(req.rgba, lut, req.lutSize ?? 33);
    applySpatial(req.rgba, req.width, req.height, req.params, req.at);
    return Promise.resolve(req.rgba);
  }
  const id = ++seq;
  return new Promise((ok, bad) => {
    pending.set(id, { ok: (r) => ok(r.rgba!), bad });
    w.postMessage({ ...req, id }, [req.rgba.buffer]);
  });
}

/** A baked colour LUT of the edit (for .cube and Lightroom profile export). */
export function lutOf(params: EditParams, n: number, ext?: ExtLut | null): Promise<Float32Array> {
  const w = getWorker();
  if (!w) return Promise.resolve(compose(bakeLut(params, n), n, ext));
  const id = ++seq;
  return new Promise((ok, bad) => {
    pending.set(id, { ok: (r) => ok(r.lut!), bad });
    w.postMessage({ kind: "lut", params, lutSize: n, ext, id } satisfies RenderRequest);
  });
}

export function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" } as CanvasRenderingContext2DSettings);
  if (!ctx) throw new Error("This browser can't give us a canvas to read the image.");
  return { c, ctx };
}

/** The photo with the edit's geometry only (the "before", and the crop tool's frame). */
export function geometryOnly(src: CanvasImageSource, w: number, h: number, p: EditParams, maxSide: number, frame = false): ImageData {
  const g = frame ? { ...p, crop: { x: 0, y: 0, w: 1, h: 1 } } : p;
  const { width, height } = outputSize(w, h, g, maxSide);
  const { ctx } = makeCanvas(width, height);
  drawGeometry(ctx, src, w, h, p, width, height, frame);
  return ctx.getImageData(0, 0, width, height);
}

/** The finished photo, at most maxSide pixels on its long side. */
export async function render(src: CanvasImageSource, w: number, h: number, p: EditParams, maxSide: number, lutSize = 33, ext?: ExtLut | null, masks?: Mask[]): Promise<ImageData> {
  const img = geometryOnly(src, w, h, p, maxSide);
  const rgba = await run({ kind: "pixels", rgba: img.data, width: img.width, height: img.height, params: p, lutSize, ext, masks: masks?.filter((m) => hasEffect(m) || m.id === p.motion?.mask) });
  return new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, img.width, img.height);
}

/** A draft rendered small, drawn up to the full preview size so the picture doesn't jump. */
function upscale(img: ImageData, w: number, h: number): ImageData {
  if (img.width === w && img.height === h) return img;
  const { c: a, ctx: ax } = makeCanvas(img.width, img.height);
  ax.putImageData(img, 0, 0);
  const { ctx } = makeCanvas(w, h);
  ctx.imageSmoothingQuality = "medium";
  ctx.drawImage(a, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/**
 * Latest-wins previews: call schedule() as often as you like; onDone gets each finished frame.
 * While requests come quickly (a slider being dragged), frames are drafts: about half the size,
 * with a coarser colour table, so they keep up on a phone. A full-quality frame follows a moment
 * after the last change.
 */
export function previewQueue(onDone: (img: ImageData, params: EditParams) => void, onError?: (e: Error) => void) {
  let busy = false;
  let next: (() => Promise<{ img: ImageData; p: EditParams }>) | null = null;
  let lastAt = 0;
  let timer = 0;
  const pump = async () => {
    if (busy || !next) return;
    const job = next;
    next = null;
    busy = true;
    try {
      const { img, p } = await job();
      onDone(img, p);
    } catch (e) {
      onError?.(e instanceof Error ? e : new Error(String(e)));
    } finally {
      busy = false;
      pump();
    }
  };
  return {
    schedule(src: CanvasImageSource, w: number, h: number, p: EditParams, maxSide: number, ext?: ExtLut | null, masks?: Mask[]) {
      const now = performance.now();
      const rapid = now - lastAt < 250;
      lastAt = now;
      clearTimeout(timer);
      const full = async () => ({ img: await render(src, w, h, p, maxSide, 33, ext, masks), p });
      if (!rapid) next = full;
      else {
        const target = outputSize(w, h, p, maxSide);
        next = async () => ({ img: upscale(await render(src, w, h, p, Math.max(480, Math.round(maxSide * 0.5)), 17, ext, masks), target.width, target.height), p });
        timer = window.setTimeout(() => {
          next = full;
          pump();
        }, 260);
      }
      pump();
    },
  };
}

/* ---------- RAW photos: linear data kept in the worker, tone applied there ---------- */

const mainRaws = new Map<string, { lin: Uint16Array; width: number; height: number; scale: number }>();

/** Hand a RAW photo's linear data to the worker (a copy: the caller keeps its own). */
export function rawSet(key: string, lin: Uint16Array, width: number, height: number, scale: number): Promise<void> {
  const w = getWorker();
  if (!w) {
    mainRaws.set(key, { lin, width, height, scale });
    return Promise.resolve();
  }
  const id = ++seq;
  const copy = lin.slice();
  return new Promise((ok, bad) => {
    pending.set(id, { ok: () => ok(), bad });
    w.postMessage({ kind: "rawSet", key, lin: copy, width, height, scale, id } satisfies RenderRequest, [copy.buffer]);
  });
}

/**
 * Noise reduction on linear RGB, in the worker. `lin` is moved there (and is unusable after) unless
 * keep is set, in which case a copy goes.
 */
export async function denoiseLin(lin: Uint16Array, width: number, height: number, nr: Nr, scale: number, keep = true, levels?: NoiseLevels): Promise<Uint16Array> {
  if (!hasNr(nr)) return lin;
  const w = getWorker();
  if (!w) return denoise(lin, width, height, nr, scale, levels);
  const id = ++seq;
  const send = keep ? lin.slice() : lin;
  return new Promise((ok, bad) => {
    pending.set(id, { ok: (r) => ok(r.lin!), bad });
    w.postMessage({ kind: "denoise", lin: send, width, height, nr: { noise: nr.noise, colorNoise: nr.colorNoise }, scale, levels, id } satisfies RenderRequest, [send.buffer]);
  });
}

/** The 8-bit picture of a RAW photo with a tone, as ImageData. */
export function rawTone(key: string, tone: RawTone, width: number, height: number): Promise<ImageData> {
  const w = getWorker();
  if (!w) {
    const r = mainRaws.get(key);
    if (!r) return Promise.reject(new Error("raw data missing"));
    return Promise.resolve(new ImageData(rawBase(cleanLinear(r, tone), r.width, r.height, tone, r.scale) as Uint8ClampedArray<ArrayBuffer>, width, height));
  }
  const id = ++seq;
  return new Promise((ok, bad) => {
    pending.set(id, { ok: (r) => ok(new ImageData(r.rgba! as Uint8ClampedArray<ArrayBuffer>, width, height)), bad });
    w.postMessage({ kind: "rawBase", key, tone, id } satisfies RenderRequest);
  });
}

/**
 * A window of the finished photo at full resolution (the 100 % loupe). `src` holds only `srcRect`
 * of a fullW × fullH photo; `win` is in full-resolution output pixels.
 */
export async function renderWindow(
  src: CanvasImageSource,
  srcRect: { x: number; y: number; w: number; h: number },
  fullW: number,
  fullH: number,
  p: EditParams,
  win: { x: number; y: number; w: number; h: number },
  ext?: ExtLut | null,
  masks?: Mask[],
): Promise<ImageData> {
  const { width: OW, height: OH } = outputSize(fullW, fullH, p);
  // motion blur reads pixels around the window: draw a margin (capped), then keep the window
  const mg = Math.min(1200, motionReach(p.motion, OW, OH, win));
  const big = { x: Math.max(0, win.x - mg), y: Math.max(0, win.y - mg), w: 0, h: 0 };
  big.w = Math.min(OW, win.x + win.w + mg) - big.x;
  big.h = Math.min(OH, win.y + win.h + mg) - big.y;
  const { ctx } = makeCanvas(big.w, big.h);
  const part: Part = { offsetX: big.x, offsetY: big.y, srcRect };
  drawGeometry(ctx, src, fullW, fullH, p, OW, OH, false, part);
  const img = ctx.getImageData(0, 0, big.w, big.h);
  // masks are placed through the crop: the window is a smaller crop of the same frame
  const c = p.crop;
  const crop = { x: c.x + (big.x / OW) * c.w, y: c.y + (big.y / OH) * c.h, w: (big.w / OW) * c.w, h: (big.h / OH) * c.h };
  const rgba = await run({ kind: "pixels", rgba: img.data, width: big.w, height: big.h, params: { ...p, crop }, lutSize: 33, ext, masks, at: { ox: big.x, oy: big.y, fullW: OW, fullH: OH } });
  if (!mg) return new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, win.w, win.h);
  const out = new Uint8ClampedArray(win.w * win.h * 4);
  for (let y = 0; y < win.h; y++) out.set(rgba.subarray(((win.y - big.y + y) * big.w + win.x - big.x) * 4, ((win.y - big.y + y) * big.w + win.x - big.x + win.w) * 4), y * win.w * 4);
  return new ImageData(out, win.w, win.h);
}
