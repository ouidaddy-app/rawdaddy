/**
 * Crop, rotate, flip and straighten. The crop rectangle lives in the "frame": the photo after
 * 90° turns and the flip, straightened and scaled up just enough that no empty corner shows.
 */
import type { Aspect, Crop, EditParams } from "./model";

export type Geo = Pick<EditParams, "rotate" | "flipH" | "straighten" | "crop" | "aspect">;

/** Width and height after the 90° turns. */
export const turned = (w: number, h: number, rotate: number): [number, number] => (rotate % 180 ? [h, w] : [w, h]);

/** How much a W×H image must grow, turned by `deg`, to still cover a W×H frame. */
export function coverScale(W: number, H: number, deg: number): number {
  const a = (Math.abs(deg) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return Math.max((W * c + H * s) / W, (W * s + H * c) / H);
}

/** Width ÷ height an aspect asks for, or null for free. */
export function aspectRatio(a: Aspect, W: number, H: number): number | null {
  if (a === "free") return null;
  if (a === "original") return W / H;
  const [x, y] = a.split(":").map(Number);
  return x / y;
}

/** The largest crop of the given ratio (in pixels of a W×H frame) centred on the old crop's centre. */
export function fitCrop(c: Crop, ratio: number | null, W: number, H: number): Crop {
  if (!ratio) return c;
  const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  // in normalised units a crop of ratio R has w/h = R * H / W
  const r = (ratio * H) / W;
  let w = c.w, h = w / r;
  if (h > c.h) {
    h = c.h;
    w = h * r;
  }
  // grow to the largest that fits the frame around the same centre
  const grow = Math.min(1 / w, 1 / h);
  w *= grow;
  h *= grow;
  w = Math.min(w, 1);
  h = Math.min(h, 1);
  const x = Math.min(1 - w, Math.max(0, cx - w / 2)), y = Math.min(1 - h, Math.max(0, cy - h / 2));
  return { x, y, w, h };
}

/** Pixel size of the edited photo, optionally scaled to fit maxSide. */
export function outputSize(w: number, h: number, g: Geo, maxSide = Infinity): { width: number; height: number; scale: number } {
  const [W, H] = turned(w, h, g.rotate);
  const cw = g.crop.w * W, ch = g.crop.h * H;
  const scale = Math.min(1, maxSide / Math.max(cw, ch));
  return { width: Math.max(1, Math.round(cw * scale)), height: Math.max(1, Math.round(ch * scale)), scale };
}

export const isIdentityGeometry = (g: Geo) =>
  g.rotate === 0 && !g.flipH && g.straighten === 0 && g.crop.x === 0 && g.crop.y === 0 && g.crop.w === 1 && g.crop.h === 1;

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Part of a drawing: the output starts at (offsetX, offsetY), and src holds only srcRect of the photo. */
export interface Part {
  offsetX: number;
  offsetY: number;
  srcRect?: { x: number; y: number; w: number; h: number };
}

/**
 * Draw `src` (w×h) into ctx with the edit's geometry, filling outW×outH.
 * With `frame`, draws the whole straightened frame instead (for the crop tool).
 * With `part`, draws only a window of that output (the 100 % loupe), from a piece of the photo.
 */
export function drawGeometry(ctx: Ctx, src: CanvasImageSource, w: number, h: number, g: Geo, outW: number, outH: number, frame = false, part?: Part) {
  const [W, H] = turned(w, h, g.rotate);
  const crop = frame ? { x: 0, y: 0, w: 1, h: 1 } : g.crop;
  const k = outW / (crop.w * W);
  const ccx = (crop.x + crop.w / 2 - 0.5) * W, ccy = (crop.y + crop.h / 2 - 0.5) * H;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, part ? ctx.canvas.width : outW, part ? ctx.canvas.height : outH);
  if (part) ctx.translate(-part.offsetX, -part.offsetY);
  ctx.translate(outW / 2, outH / 2);
  ctx.scale(k, k);
  ctx.translate(-ccx, -ccy);
  ctx.rotate((g.straighten * Math.PI) / 180);
  const s = coverScale(W, H, g.straighten);
  ctx.scale(s, s);
  // mirror what you see (after the 90° turns), so Flip always flips left and right
  if (g.flipH) ctx.scale(-1, 1);
  ctx.rotate((g.rotate * Math.PI) / 180);
  const r = part?.srcRect;
  if (r) ctx.drawImage(src, -w / 2 + r.x, -h / 2 + r.y, r.w, r.h);
  else ctx.drawImage(src, -w / 2, -h / 2, w, h);
  ctx.restore();
}

/* ---------- the same geometry as plain maths, to find which part of the photo a window shows ---------- */

/** 2D affine [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f (the canvas convention). */
export type Affine = [number, number, number, number, number, number];
const mul = (m: Affine, n: Affine): Affine => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const T = (x: number, y: number): Affine => [1, 0, 0, 1, x, y];
const S = (x: number, y = x): Affine => [x, 0, 0, y, 0, 0];
const R = (deg: number): Affine => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [c, s, -s, c, 0, 0];
};
export function invert(m: Affine): Affine {
  const det = m[0] * m[3] - m[1] * m[2];
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}
export const apply = (m: Affine, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Photo pixels (0..w, 0..h) → output pixels (0..outW, 0..outH): the transform drawGeometry uses. */
export function geometryMatrix(w: number, h: number, g: Geo, outW: number, outH: number): Affine {
  const [W, H] = turned(w, h, g.rotate);
  const k = outW / (g.crop.w * W);
  const ccx = (g.crop.x + g.crop.w / 2 - 0.5) * W, ccy = (g.crop.y + g.crop.h / 2 - 0.5) * H;
  const s = coverScale(W, H, g.straighten);
  let m = mul(T(outW / 2, outH / 2), S(k));
  m = mul(m, T(-ccx, -ccy));
  m = mul(m, R(g.straighten));
  m = mul(m, S(s));
  if (g.flipH) m = mul(m, S(-1, 1));
  m = mul(m, R(g.rotate));
  return mul(m, T(-w / 2, -h / 2));
}

/** The part of the photo (pixel box, with a margin, inside 0..w × 0..h) that an output window shows. */
export function sourceBox(w: number, h: number, g: Geo, outW: number, outH: number, win: { x: number; y: number; w: number; h: number }, margin = 8) {
  const inv = invert(geometryMatrix(w, h, g, outW, outH));
  const pts = [
    apply(inv, win.x, win.y),
    apply(inv, win.x + win.w, win.y),
    apply(inv, win.x, win.y + win.h),
    apply(inv, win.x + win.w, win.y + win.h),
  ];
  const x0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[0])) - margin)), y0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[1])) - margin));
  const x1 = Math.min(w, Math.ceil(Math.max(...pts.map((p) => p[0])) + margin)), y1 = Math.min(h, Math.ceil(Math.max(...pts.map((p) => p[1])) + margin));
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}
