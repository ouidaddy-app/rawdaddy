/**
 * Effects that depend on neighbouring pixels or on position, so no 3D LUT can carry them:
 * clarity (midtone local contrast), sharpening, vignette and film grain.
 *
 * Sizes are relative to the image's short side, so the preview (a smaller copy) and the
 * full-size export look the same. Grain is a fixed pattern, not random per render, so it
 * doesn't shimmer while you drag a slider.
 */
import type { EditParams } from "./model";

type Spatial = Pick<EditParams, "clarity" | "sharpness" | "vignette" | "grain">;
export const hasSpatial = (p: Spatial) => p.clarity !== 0 || p.sharpness > 0 || p.vignette.amount !== 0 || p.grain.amount > 0;

const luma = (px: Uint8ClampedArray, n: number) => {
  const L = new Float32Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) L[j] = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
  return L;
};

/** Box blur of a single channel, `passes` times (three passes ≈ Gaussian). */
export function boxBlur(src: Float32Array, w: number, h: number, r: number, passes = 3): Float32Array {
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  const d = 2 * r + 1;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += a[row + Math.min(w - 1, Math.max(0, k))];
      for (let x = 0; x < w; x++) {
        b[row + x] = sum / d;
        sum += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += b[Math.min(h - 1, Math.max(0, k)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = sum / d;
        sum += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}

const hash = (x: number, y: number, s: number) => {
  let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295 - 0.5;
};
/** Smooth value noise at (x, y) in cells. */
function noise(x: number, y: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Where a piece sits in the whole picture (the 100 % loupe renders only a window). */
export interface At {
  ox: number;
  oy: number;
  fullW: number;
  fullH: number;
}

/** Apply the spatial effects in place. With `at`, px is a window of a fullW × fullH picture. */
export function applySpatial(px: Uint8ClampedArray, w: number, h: number, p: Spatial, at?: At): void {
  if (!hasSpatial(p)) return;
  const n = w * h;
  const ox = at?.ox ?? 0, oy = at?.oy ?? 0, FW = at?.fullW ?? w, FH = at?.fullH ?? h;
  const short = Math.min(FW, FH);

  // clarity: add back (or take away) local contrast, mostly in the midtones
  if (p.clarity) {
    const L = luma(px, n);
    const B = boxBlur(L, w, h, Math.max(2, Math.round(short * 0.012)));
    const k = (p.clarity / 100) * (p.clarity > 0 ? 1.1 : 0.9);
    for (let i = 0, j = 0; j < n; i += 4, j++) {
      const mid = 1 - Math.abs(L[j] / 127.5 - 1);
      const d = (L[j] - B[j]) * k * (0.25 + 0.75 * mid);
      px[i] += d;
      px[i + 1] += d;
      px[i + 2] += d;
    }
  }

  // sharpening: unsharp mask on brightness, fine radius
  if (p.sharpness > 0) {
    const L = luma(px, n);
    const B = boxBlur(L, w, h, Math.max(1, Math.round(short / 2400)), 2);
    const k = (p.sharpness / 150) * 1.3;
    for (let i = 0, j = 0; j < n; i += 4, j++) {
      const d = (L[j] - B[j]) * k;
      px[i] += d;
      px[i + 1] += d;
      px[i + 2] += d;
    }
  }

  // vignette: darken (or lighten) toward the corners, shaped like the frame
  if (p.vignette.amount) {
    const a = p.vignette.amount / 100;
    const start = 0.25 + (p.vignette.midpoint / 100) * 0.55;
    const soft = 0.08 + (p.vignette.feather / 100) * 0.85;
    const cx = (FW - 1) / 2, cy = (FH - 1) / 2;
    for (let y = 0; y < h; y++) {
      const dy = (y + oy - cy) / cy;
      for (let x = 0; x < w; x++) {
        const dx = (x + ox - cx) / cx;
        const d = Math.sqrt((dx * dx + dy * dy) / 2);
        const t = Math.min(1, Math.max(0, (d - start) / soft));
        const f = t * t * (3 - 2 * t) * Math.abs(a);
        if (!f) continue;
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) px[i + c] = a < 0 ? px[i + c] * (1 - f * 0.9) : px[i + c] + (255 - px[i + c]) * f * 0.8;
      }
    }
  }

  // grain: luminance noise, strongest in the midtones, size relative to the frame
  if (p.grain.amount > 0) {
    const cell = Math.max(0.6, (0.7 + (p.grain.size / 100) * 2.8) * (short / 1600));
    const amt = (p.grain.amount / 100) * 46;
    const rough = p.grain.roughness / 100;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const fine = noise((x + ox) / cell, (y + oy) / cell, 1);
        const coarse = noise((x + ox) / (cell * 2.3), (y + oy) / (cell * 2.3), 2);
        const g = fine * (0.55 + 0.45 * rough) + coarse * (0.45 - 0.35 * rough);
        const l = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
        const d = g * amt * (0.3 + 2.8 * l * (1 - l));
        px[i] += d;
        px[i + 1] += d;
        px[i + 2] += d;
      }
    }
  }
}
