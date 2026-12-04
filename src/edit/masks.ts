/**
 * Masks: local adjustments through a linear or radial gradient, a painted brush area, or the whole
 * photo; any of them can be painted onto or erased with the brush, and narrowed to a range of
 * brightness and of colour. Positions are fractions of the photo's frame after rotation and straightening, before
 * the crop, so re-cropping doesn't move a mask on the picture.
 *
 * Each mask's adjustments are added to the photo's own and baked into a second colour LUT; the
 * renderer blends that result in by the mask's weight (see render.worker.ts).
 */
import type { Crop, EditParams } from "./model";

export const LOCAL_KEYS = ["exposure", "contrast", "highlights", "shadows", "temp", "tint", "saturation"] as const;
export type LocalKey = (typeof LOCAL_KEYS)[number];
export type LocalAdj = Record<LocalKey, number>;

/** One brush stroke: points in frame coordinates, a radius as a fraction of the frame's height. */
export interface Stroke {
  mode: "add" | "erase";
  r: number;
  /** 0 is a hard edge, 100 fades from the centre */
  feather: number;
  /** x0, y0, x1, y1, … */
  pts: number[];
}
/** A colour to keep, in Oklab, and how far from it still counts (0..100). */
export interface ColorPick {
  L: number;
  a: number;
  b: number;
  tol: number;
}

interface Base {
  id: string;
  name: string;
  on: boolean;
  invert: boolean;
  adj: LocalAdj;
  /** Only pixels whose brightness (0..100) is inside [lo, hi] are affected; soft at the edges. */
  range: { lo: number; hi: number };
  /** Only pixels close to this colour (read from the photo before any adjustment) */
  color: ColorPick | null;
  /** painted on or erased, in order, after the shape */
  strokes: Stroke[];
}
export interface LinearMask extends Base {
  kind: "linear";
  /** Full effect on the start side, none past the end. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface RadialMask extends Base {
  kind: "radial";
  cx: number;
  cy: number;
  /** Radii as fractions of the frame's width and height. */
  rx: number;
  ry: number;
  angle: number;
  /** 0 is a hard edge, 100 fades from the centre. */
  feather: number;
}
/** Starts empty: only what the brush paints. */
export interface BrushMask extends Base {
  kind: "brush";
}
/** Starts as the whole photo: meant to be narrowed by brightness or colour. */
export interface RangeMask extends Base {
  kind: "range";
}
export type Mask = LinearMask | RadialMask | BrushMask | RangeMask;

/** The brush's Size slider (1..100) as a radius, a fraction of the frame's height. */
export const brushRadius = (size: number) => 0.004 + (Math.max(1, Math.min(100, size)) / 100) ** 1.6 * 0.22;

export const noAdj = (): LocalAdj => ({ exposure: 0, contrast: 0, highlights: 0, shadows: 0, temp: 0, tint: 0, saturation: 0 });
const FULL = { lo: 0, hi: 100 };

export function newMask(kind: Mask["kind"], name: string): Mask {
  const base = { id: Math.random().toString(36).slice(2, 10), name, on: true, invert: false, adj: noAdj(), range: { ...FULL }, color: null, strokes: [] };
  if (kind === "linear") return { ...base, kind, x0: 0.5, y0: 0.15, x1: 0.5, y1: 0.55 };
  if (kind === "radial") return { ...base, kind, cx: 0.5, cy: 0.5, rx: 0.28, ry: 0.28, angle: 0, feather: 50 };
  return { ...base, kind };
}

const MAX_POINTS = 20000;
function cleanStrokes(v: unknown): Stroke[] {
  if (!Array.isArray(v)) return [];
  let budget = MAX_POINTS;
  const out: Stroke[] = [];
  for (const s of v.slice(0, 400)) {
    if (!s || typeof s !== "object") continue;
    const o = s as Record<string, unknown>;
    const pts = (Array.isArray(o.pts) ? o.pts : []).slice(0, Math.min(4000, budget) * 2).map((x) => num(x, -1, 2, 0));
    if (pts.length < 2) continue;
    if (pts.length % 2) pts.pop();
    budget -= pts.length / 2;
    out.push({ mode: o.mode === "erase" ? "erase" : "add", r: num(o.r, 0.001, 0.5, 0.05), feather: num(o.feather, 0, 100, 50), pts });
    if (budget <= 0) break;
  }
  return out;
}
function cleanColor(v: unknown): ColorPick | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return { L: num(o.L, 0, 1, 0.5), a: num(o.a, -0.5, 0.5, 0), b: num(o.b, -0.5, 0.5, 0), tol: num(o.tol, 0, 100, 30) };
}

const num = (v: unknown, lo: number, hi: number, d: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

export function normalizeMasks(v: unknown): Mask[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 12).flatMap((m): Mask[] => {
    if (!m || typeof m !== "object") return [];
    const o = m as Record<string, unknown>;
    const a = (o.adj ?? {}) as Record<string, unknown>;
    const r = (o.range ?? {}) as Record<string, unknown>;
    const lo = num(r.lo, 0, 100, 0);
    const base = {
      id: typeof o.id === "string" && o.id ? o.id.slice(0, 32) : Math.random().toString(36).slice(2, 10),
      name: String(o.name ?? "").slice(0, 60),
      on: o.on !== false,
      invert: o.invert === true,
      adj: {
        exposure: num(a.exposure, -4, 4, 0),
        contrast: num(a.contrast, -100, 100, 0),
        highlights: num(a.highlights, -100, 100, 0),
        shadows: num(a.shadows, -100, 100, 0),
        temp: num(a.temp, -100, 100, 0),
        tint: num(a.tint, -100, 100, 0),
        saturation: num(a.saturation, -100, 100, 0),
      },
      range: { lo, hi: num(r.hi, lo, 100, 100) },
      color: cleanColor(o.color),
      strokes: cleanStrokes(o.strokes),
    };
    if (o.kind === "linear") return [{ ...base, kind: "linear", x0: num(o.x0, -1, 2, 0.5), y0: num(o.y0, -1, 2, 0.15), x1: num(o.x1, -1, 2, 0.5), y1: num(o.y1, -1, 2, 0.55) }];
    if (o.kind === "radial")
      return [{ ...base, kind: "radial", cx: num(o.cx, -1, 2, 0.5), cy: num(o.cy, -1, 2, 0.5), rx: num(o.rx, 0.01, 2, 0.28), ry: num(o.ry, 0.01, 2, 0.28), angle: num(o.angle, -180, 180, 0), feather: num(o.feather, 0, 100, 50) }];
    if (o.kind === "brush" || o.kind === "range") return [{ ...base, kind: o.kind }];
    return [];
  });
}

export const hasEffect = (m: Mask) => m.on && LOCAL_KEYS.some((k) => m.adj[k] !== 0);

/** The photo's parameters with a mask's adjustments added on top. */
export function localParams(p: EditParams, a: LocalAdj): EditParams {
  const c = (v: number) => Math.max(-100, Math.min(100, v));
  return {
    ...p,
    exposure: Math.max(-5, Math.min(5, p.exposure + a.exposure)),
    contrast: c(p.contrast + a.contrast),
    highlights: c(p.highlights + a.highlights),
    shadows: c(p.shadows + a.shadows),
    temp: c(p.temp + a.temp),
    tint: c(p.tint + a.tint),
    saturation: c(p.saturation + a.saturation),
  };
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Paint one stroke into w (output pixels), as soft round stamps along its path. */
function paint(w: Float32Array, width: number, height: number, s: Stroke, crop: Crop) {
  const sx = width / crop.w, sy = height / crop.h;
  const rad = Math.max(0.5, s.r * sy);
  const hard = 1 - s.feather / 100;
  const P: [number, number][] = [];
  for (let i = 0; i < s.pts.length; i += 2) P.push([(s.pts[i] - crop.x) * sx, (s.pts[i + 1] - crop.y) * sy]);
  // the stroke's own coverage (max of its stamps), in its bounding box, then combined into w
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of P) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const bx0 = Math.max(0, Math.floor(x0 - rad)), by0 = Math.max(0, Math.floor(y0 - rad));
  const bx1 = Math.min(width, Math.ceil(x1 + rad)), by1 = Math.min(height, Math.ceil(y1 + rad));
  if (bx1 <= bx0 || by1 <= by0) return;
  const bw = bx1 - bx0, bh = by1 - by0;
  const cov = new Float32Array(bw * bh);
  const stamp = (cx: number, cy: number) => {
    const ya = Math.max(by0, Math.floor(cy - rad)), yb = Math.min(by1, Math.ceil(cy + rad));
    const xa = Math.max(bx0, Math.floor(cx - rad)), xb = Math.min(bx1, Math.ceil(cx + rad));
    for (let y = ya; y < yb; y++) {
      const dy = (y + 0.5 - cy) / rad;
      for (let x = xa; x < xb; x++) {
        const dx = (x + 0.5 - cx) / rad;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d >= 1) continue;
        const f = d <= hard ? 1 : 1 - smooth((d - hard) / Math.max(1e-6, 1 - hard));
        const j = (y - by0) * bw + (x - bx0);
        if (f > cov[j]) cov[j] = f;
      }
    }
  };
  const step = Math.max(0.5, rad * 0.25);
  stamp(P[0][0], P[0][1]);
  for (let i = 1; i < P.length; i++) {
    const [ax, ay] = P[i - 1], [bx, by] = P[i];
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / step);
    for (let k = 1; k <= n; k++) stamp(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
  }
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++) {
      const c = cov[y * bw + x];
      if (!c) continue;
      const j = (y + by0) * width + x + bx0;
      w[j] = s.mode === "add" ? Math.max(w[j], c) : w[j] * (1 - c);
    }
}

/**
 * A mask's weight for every pixel of an output image (cropped frame), 0..1: its shape, then its
 * brush strokes, then invert. The brightness and colour ranges come after (applyRanges).
 * `aspect` is the frame's width / height.
 */
export function maskWeights(m: Mask, width: number, height: number, crop: Crop, aspect: number): Float32Array {
  const w = new Float32Array(width * height);
  if (m.kind === "range") w.fill(1);
  if (m.kind === "linear" || m.kind === "radial") {
    const cos = m.kind === "radial" ? Math.cos((-m.angle * Math.PI) / 180) : 1;
    const sin = m.kind === "radial" ? Math.sin((-m.angle * Math.PI) / 180) : 0;
    let dx = 0, dy = 0, len2 = 1;
    if (m.kind === "linear") {
      dx = (m.x1 - m.x0) * aspect;
      dy = m.y1 - m.y0;
      len2 = Math.max(1e-9, dx * dx + dy * dy);
    }
    const inner = m.kind === "radial" ? 1 - m.feather / 100 : 0;
    for (let y = 0; y < height; y++) {
      const fy = crop.y + ((y + 0.5) / height) * crop.h;
      for (let x = 0; x < width; x++) {
        const fx = crop.x + ((x + 0.5) / width) * crop.w;
        let v: number;
        if (m.kind === "linear") {
          const t = ((fx - m.x0) * aspect * dx + (fy - m.y0) * dy) / len2;
          v = 1 - smooth(t);
        } else {
          const px = (fx - m.cx) * aspect, py = fy - m.cy;
          const u = (px * cos - py * sin) / (m.rx * aspect), q = (px * sin + py * cos) / m.ry;
          const e = Math.sqrt(u * u + q * q);
          v = e <= inner ? 1 : e >= 1 ? 0 : 1 - smooth((e - inner) / Math.max(1e-6, 1 - inner));
        }
        w[y * width + x] = v;
      }
    }
  }
  for (const s of m.strokes ?? []) paint(w, width, height, s, crop);
  if (m.invert) for (let j = 0; j < w.length; j++) w[j] = 1 - w[j];
  return w;
}
/** @deprecated the old name: the shape and strokes, before ranges */
export const geometryWeights = maskWeights;

/* ---------- colour ---------- */

const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  LIN[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
/** sRGB 0..255 → Oklab (Björn Ottosson). */
export function oklab8(r: number, g: number, b: number): [number, number, number] {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** Multiply in the colour range: colours near the pick count, by hue and chroma first, a little by lightness. */
export function applyColor(w: Float32Array, src: Uint8ClampedArray, c: ColorPick) {
  const T = 0.025 + (c.tol / 100) * 0.22, inner = T * 0.45, outer = T * 1.25;
  for (let i = 0, j = 0; j < w.length; i += 4, j++) {
    if (!w[j]) continue;
    const [L, a, b] = oklab8(src[i], src[i + 1], src[i + 2]);
    const d = Math.sqrt((a - c.a) ** 2 + (b - c.b) ** 2 + 0.25 * (L - c.L) ** 2);
    w[j] *= d <= inner ? 1 : d >= outer ? 0 : 1 - smooth((d - inner) / (outer - inner));
  }
}

/** Both ranges, read from the photo before any adjustment. */
export function applyRanges(w: Float32Array, src: Uint8ClampedArray, m: Mask) {
  applyRange(w, src, m.range);
  if (m.color) applyColor(w, src, m.color);
}

/** Multiply in the brightness range, read from the photo before any adjustment. */
export function applyRange(w: Float32Array, src: Uint8ClampedArray, r: { lo: number; hi: number }) {
  if (r.lo <= 0 && r.hi >= 100) return;
  const lo = r.lo / 100, hi = r.hi / 100, soft = 0.08;
  for (let i = 0, j = 0; j < w.length; i += 4, j++) {
    if (!w[j]) continue;
    const l = (0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2]) / 255;
    const a = lo <= 0 ? 1 : smooth((l - (lo - soft)) / soft);
    const b = hi >= 1 ? 1 : smooth((hi + soft - l) / soft);
    w[j] *= a * b;
  }
}

/** The frame's width / height, from an output image and the crop that made it. */
export const frameAspect = (width: number, height: number, crop: Crop) => width / crop.w / (height / crop.h);
