/** Lay a second 3D LUT over a first, at an amount: the result is one LUT of the first's size. */
import type { ExtLut } from "./render.worker";

/** Trilinear sample of an n³ [r][g][b][c] LUT at (r, g, b) in 0..1. */
export function sampleLut(lut: ArrayLike<number>, n: number, r: number, g: number, b: number, out: Float32Array | number[]) {
  const m = n - 1;
  const pr = Math.min(1, Math.max(0, r)) * m, pg = Math.min(1, Math.max(0, g)) * m, pb = Math.min(1, Math.max(0, b)) * m;
  const r0 = Math.min(pr | 0, m - 1), g0 = Math.min(pg | 0, m - 1), b0 = Math.min(pb | 0, m - 1);
  const fr = pr - r0, fg = pg - g0, fb = pb - b0;
  const sR = n * n * 3, sG = n * 3;
  const base = r0 * sR + g0 * sG + b0 * 3;
  for (let c = 0; c < 3; c++) {
    const o = base + c;
    const c00 = lut[o] + (lut[o + sR] - lut[o]) * fr;
    const c10 = lut[o + sG] + (lut[o + sR + sG] - lut[o + sG]) * fr;
    const c01 = lut[o + 3] + (lut[o + sR + 3] - lut[o + 3]) * fr;
    const c11 = lut[o + sG + 3] + (lut[o + sR + sG + 3] - lut[o + sG + 3]) * fr;
    out[c] = (c00 + (c10 - c00) * fg) * (1 - fb) + (c01 + (c11 - c01) * fg) * fb;
  }
}

export function compose(base: Float32Array, n: number, ext?: Pick<ExtLut, "lut" | "n" | "amount"> | null): Float32Array {
  if (!ext || ext.amount <= 0) return base;
  const out = new Float32Array(base.length);
  const s = new Float32Array(3);
  for (let i = 0; i < base.length; i += 3) {
    sampleLut(ext.lut, ext.n, base[i], base[i + 1], base[i + 2], s);
    out[i] = base[i] + (s[0] - base[i]) * ext.amount;
    out[i + 1] = base[i + 1] + (s[1] - base[i + 1]) * ext.amount;
    out[i + 2] = base[i + 2] + (s[2] - base[i + 2]) * ext.amount;
  }
  return out;
}
