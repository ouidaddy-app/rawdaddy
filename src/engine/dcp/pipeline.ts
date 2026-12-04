/**
 * DNG/ACR camera-profile pipeline model: HueSatMap -> LookTable -> tone curve, in ProPhoto linear.
 * Port of Extra Sauce's app/pipeline.py (GPL-3.0). Colours are Float64Array triples (n * 3).
 * Kept deliberately close to the numpy original, including its edge cases, so results match.
 */
import { ACR3 } from "./acr3";
import { arr, num, readDcp, type DcpInfo } from "./file";

/* ---------- small maths ---------- */

export type M3 = number[]; // row-major 3x3

/** numpy-style remainder: same sign as the divisor */
export function pymod(x: number, m: number): number {
  let r = x % m;
  if (r !== 0 && r < 0 !== m < 0) r += m;
  return r;
}

export function mmul(a: M3, b: M3): M3 {
  const o = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return o;
}

/** 3x3 inverse by Gaussian elimination with partial pivoting (like LAPACK). */
export function minv(m: M3): M3 {
  const a = [[m[0], m[1], m[2], 1, 0, 0], [m[3], m[4], m[5], 0, 1, 0], [m[6], m[7], m[8], 0, 0, 1]];
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    if (d === 0) throw new Error("Singular matrix in camera profile.");
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = a[r][c] / d;
      for (let k = c; k < 6; k++) a[r][k] -= f * a[c][k];
    }
  }
  return [0, 1, 2].flatMap((r) => [a[r][3] / a[r][r], a[r][4] / a[r][r], a[r][5] / a[r][r]]);
}

/**
 * Solve J x = b for 3x3 J, following LAPACK's dgesv step for step (dgetf2 + dgetrs), as numpy does:
 * pivot on the largest entry, scale by the pivot's reciprocal, then forward and column-wise back
 * substitution. Matching the rounding matters: the Newton inversion that calls this is sensitive.
 */
export function solve3(J: number[], bIn: number[]): number[] {
  const a = [J[0], J[1], J[2], J[3], J[4], J[5], J[6], J[7], J[8]];
  const piv = [0, 1, 2];
  for (let j = 0; j < 3; j++) {
    let p = j;
    for (let r = j + 1; r < 3; r++) if (Math.abs(a[r * 3 + j]) > Math.abs(a[p * 3 + j])) p = r;
    piv[j] = p;
    if (p !== j) for (let k = 0; k < 3; k++) [a[j * 3 + k], a[p * 3 + k]] = [a[p * 3 + k], a[j * 3 + k]];
    const d = a[j * 3 + j];
    if (d !== 0) {
      if (Math.abs(d) >= 2.2250738585072014e-308) {
        const rc = 1 / d;
        for (let r = j + 1; r < 3; r++) a[r * 3 + j] *= rc;
      } else {
        for (let r = j + 1; r < 3; r++) a[r * 3 + j] /= d;
      }
    }
    for (let r = j + 1; r < 3; r++) {
      const l = a[r * 3 + j];
      for (let k = j + 1; k < 3; k++) a[r * 3 + k] -= l * a[j * 3 + k];
    }
  }
  const b = [bIn[0], bIn[1], bIn[2]];
  for (let j = 0; j < 3; j++) if (piv[j] !== j) [b[j], b[piv[j]]] = [b[piv[j]], b[j]];
  for (let j = 0; j < 3; j++) for (let i = j + 1; i < 3; i++) b[i] -= b[j] * a[i * 3 + j];
  for (let k = 2; k >= 0; k--) {
    if (b[k] !== 0) {
      b[k] /= a[k * 3 + k];
      for (let i = 0; i < k; i++) b[i] -= b[k] * a[i * 3 + k];
    }
  }
  return b;
}

/** out = x @ m.T for every triple */
export function applyM(x: Float64Array, m: M3, scale = 1): Float64Array {
  const o = new Float64Array(x.length);
  for (let i = 0; i < x.length; i += 3) {
    const a = x[i], b = x[i + 1], c = x[i + 2];
    o[i] = (a * m[0] + b * m[1] + c * m[2]) / scale;
    o[i + 1] = (a * m[3] + b * m[4] + c * m[5]) / scale;
    o[i + 2] = (a * m[6] + b * m[7] + c * m[8]) / scale;
  }
  return o;
}

/* ---------- colour spaces ---------- */

export const D50 = [0.9642, 1.0, 0.8249];
const PP_RAW: M3 = [0.7976749, 0.1351917, 0.0313534, 0.2880402, 0.7118741, 0.0000857, 0.0, 0.0, 0.82521];
/** XYZ(D50) -> ProPhoto linear */
export const XYZ_TO_PP = minv(PP_RAW);
export const PP_TO_XYZ = minv(XYZ_TO_PP);

/** sRGB encode, no upper clip (Extra Sauce transfer.srgb_enc) */
export function srgbEnc(v: number): number {
  v = Math.max(v, 0);
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}
/** sRGB decode, no clip (Extra Sauce transfer.srgb_dec) */
export function srgbDec(e: number): number {
  return e <= 0.04045 ? e / 12.92 : Math.pow((e + 0.055) / 1.055, 2.4);
}

/** ProPhoto linear -> CIELAB (D50), into out[o..o+2] */
export function lab(pp: Float64Array): Float64Array {
  const out = new Float64Array(pp.length);
  const M = PP_TO_XYZ;
  const k = 216 / 24389, kk = 24389 / 27;
  const f = (t: number) => (t > k ? Math.cbrt(t) : (kk * t + 16) / 116);
  for (let i = 0; i < pp.length; i += 3) {
    const r = Math.max(pp[i], 0), g = Math.max(pp[i + 1], 0), b = Math.max(pp[i + 2], 0);
    const fx = f((r * M[0] + g * M[1] + b * M[2]) / D50[0]);
    const fy = f((r * M[3] + g * M[4] + b * M[5]) / D50[1]);
    const fz = f((r * M[6] + g * M[7] + b * M[8]) / D50[2]);
    out[i] = 116 * fy - 16;
    out[i + 1] = 500 * (fx - fy);
    out[i + 2] = 200 * (fy - fz);
  }
  return out;
}

/* ---------- HSV and tables ---------- */

/** rgb -> [h (0-6), s, v], writing into hsv */
export function rgb2hsv(r: number, g: number, b: number, hsv: number[]): void {
  const v = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const gap = v - mn;
  const s = v > 0 ? gap / v : 0;
  let h = 0;
  if (gap > 0) {
    h = r === v ? (g - b) / gap : g === v ? 2 + (b - r) / gap : 4 + (r - g) / gap;
    h = pymod(h, 6);
  }
  hsv[0] = h;
  hsv[1] = s;
  hsv[2] = v;
}

export function hsv2rgb(h: number, s: number, v: number, out: Float64Array, o: number): void {
  h = pymod(h, 6);
  const i = Math.floor(h);
  const f = h - i;
  const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  let r = 0, g = 0, b = 0; // numpy leaves zeros for i outside 0-5 (h == 6.0 after rounding)
  switch (i) {
    case 0: r = v; g = t; b = p; break;
    case 1: r = q; g = v; b = p; break;
    case 2: r = p; g = v; b = t; break;
    case 3: r = p; g = q; b = v; break;
    case 4: r = t; g = p; b = v; break;
    case 5: r = v; g = p; b = q; break;
  }
  out[o] = r;
  out[o + 1] = g;
  out[o + 2] = b;
}

export type Dims = [number, number, number]; // hues, sats, vals

/**
 * Apply a hue/sat/val table (layout [v][h][s][3] of hue shift in degrees, sat scale, val scale)
 * to hsv in place.
 */
export function hsdApply(table: ArrayLike<number>, dims: Dims, hsv: number[], srgbGamma: boolean): void {
  const [nh, ns, nv] = dims;
  const h = hsv[0], s = hsv[1], v = hsv[2];
  const hs = h * (nh / 6.0);
  const ss = s * (ns - 1);
  let venc = v;
  if (srgbGamma) venc = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(Math.max(v, 0), 1 / 2.4) - 0.055;
  const vs = nv > 1 ? venc * (nv - 1) : 0;
  const h0 = Math.min(Math.max(Math.floor(hs), 0), nh - 1);
  const h1 = (h0 + 1) % nh;
  const s0 = Math.min(Math.max(Math.floor(ss), 0), ns - 2);
  const v0 = Math.min(Math.max(Math.floor(vs), 0), Math.max(nv - 2, 0));
  const v1 = Math.min(v0 + 1, nv - 1);
  const hf = hs - h0, sf = ss - s0;
  const vf = nv === 1 ? 0 : vs - v0;
  let a0 = 0, a1 = 0, a2 = 0;
  const vis = [v0, v1], vws = [1 - vf, vf];
  const his = [h0, h1], hws = [1 - hf, hf];
  const sis = [s0, s0 + 1], sws = [1 - sf, sf];
  for (let a = 0; a < 2; a++)
    for (let bb = 0; bb < 2; bb++)
      for (let c = 0; c < 2; c++) {
        const w = vws[a] * hws[bb] * sws[c];
        const o = ((vis[a] * nh + his[bb]) * ns + sis[c]) * 3;
        a0 += w * table[o];
        a1 += w * table[o + 1];
        a2 += w * table[o + 2];
      }
  hsv[0] = h + (a0 * 6.0) / 360.0;
  hsv[1] = s * a1;
  if (srgbGamma) {
    const ve = venc * a2;
    hsv[2] = ve <= 0.04045 ? ve / 12.92 : Math.pow(Math.max((ve + 0.055) / 1.055, 0), 2.4);
  } else {
    hsv[2] = v * a2;
  }
}

/** numpy.interp */
export function interp(x: number, xp: ArrayLike<number>, fp: ArrayLike<number>): number {
  const n = xp.length;
  if (x <= xp[0]) return fp[0];
  if (x >= xp[n - 1]) return fp[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xp[mid] <= x) lo = mid;
    else hi = mid;
  }
  const slope = (fp[lo + 1] - fp[lo]) / (xp[lo + 1] - xp[lo]);
  return slope * (x - xp[lo]) + fp[lo];
}

/** DNG RefBaselineRGBTone: curve on max & min, middle interpolated (hue-preserving). In place. */
export function rgbTone(x: Float64Array, o: number, cx: ArrayLike<number>, cy: ArrayLike<number>): void {
  const c = [Math.min(Math.max(x[o], 0), 1), Math.min(Math.max(x[o + 1], 0), 1), Math.min(Math.max(x[o + 2], 0), 1)];
  // stable order, like numpy's argsort on three values
  const idx = [0, 1, 2];
  for (let i = 1; i < 3; i++) for (let j = i; j > 0 && c[idx[j - 1]] > c[idx[j]]; j--) [idx[j - 1], idx[j]] = [idx[j], idx[j - 1]];
  const lo = c[idx[0]], mid = c[idx[1]], hi = c[idx[2]];
  const flo = interp(lo, cx, cy), fhi = interp(hi, cx, cy);
  const gap = hi - lo;
  const fmid = gap > 0 ? flo + ((fhi - flo) * (mid - lo)) / gap : fhi;
  x[o + idx[0]] = flo;
  x[o + idx[1]] = fmid;
  x[o + idx[2]] = fhi;
}

/* ---------- profiles ---------- */

// EXIF LightSource codes -> colour temperature (K)
const TEMPS: Record<number, number> = {
  1: 5500, 2: 4150, 3: 2850, 4: 5500, 9: 5500, 10: 6500, 11: 7500, 12: 6430, 13: 5000, 14: 4150, 15: 3525,
  17: 2856, 18: 4874, 19: 6774, 20: 5503, 21: 6504, 22: 7504, 23: 5003, 24: 3200,
};

export class Profile {
  info: DcpInfo;
  hsm: Float64Array;
  hsmDims: Dims;
  hsmSrgb: boolean;
  look: Float64Array | null = null;
  lookDims: Dims = [1, 2, 1];
  lookSrgb = false;
  cx: Float64Array;
  cy: Float64Array;
  fm: M3;

  constructor(bytes: ArrayBuffer | Uint8Array | DcpInfo, temp = 5500.0) {
    const d = bytes instanceof ArrayBuffer || bytes instanceof Uint8Array ? readDcp(bytes).info : bytes;
    this.info = d;
    let mix = 1.0;
    if ("CalibrationIlluminant2" in d && "ColorMatrix2" in d) {
      const t1 = TEMPS[Math.trunc(num(d.CalibrationIlluminant1) ?? 17)] ?? 2856.0;
      const t2 = TEMPS[Math.trunc(num(d.CalibrationIlluminant2)!)] ?? 6504.0;
      if (t1 !== t2) mix = Math.min(Math.max((1 / temp - 1 / t2) / (1 / t1 - 1 / t2), 0), 1);
    }
    const blend = (a: Float64Array, b: Float64Array) => Float64Array.from(a, (x, i) => mix * x + (1 - mix) * b[i]);
    if ("HueSatMapData1" in d) {
      const dims = arr(d.HueSatMapDims)!;
      this.hsmDims = [dims[0], dims[1], dims[2]];
      const m1 = arr(d.HueSatMapData1)!;
      const m2 = arr(d.HueSatMapData2) ?? m1;
      this.hsm = blend(m1, m2);
    } else {
      // no calibration table: identity map
      this.hsmDims = [6, 2, 1];
      this.hsm = new Float64Array(6 * 2 * 3);
      for (let i = 0; i < 12; i++) this.hsm.set([0, 1, 1], i * 3);
    }
    this.hsmSrgb = Math.trunc(num(d.HueSatMapEncoding) ?? 0) === 1;
    if ("LookTableData" in d) {
      const dims = arr(d.LookTableDims)!;
      this.lookDims = [dims[0], dims[1], dims[2]];
      this.look = Float64Array.from(arr(d.LookTableData)!);
      this.lookSrgb = Math.trunc(num(d.LookTableEncoding) ?? 0) === 1;
    }
    const tc = arr(d.ProfileToneCurve);
    if (tc) {
      this.cx = Float64Array.from({ length: tc.length / 2 }, (_, i) => tc[i * 2]);
      this.cy = Float64Array.from({ length: tc.length / 2 }, (_, i) => tc[i * 2 + 1]);
    } else {
      this.cx = Float64Array.from({ length: ACR3.length }, (_, i) => i * (1 / (ACR3.length - 1)));
      this.cx[ACR3.length - 1] = 1;
      this.cy = ACR3;
    }
    if ("ForwardMatrix1" in d) {
      const f1 = arr(d.ForwardMatrix1)!;
      const f2 = arr(d.ForwardMatrix2) ?? f1;
      this.fm = Array.from(blend(f1, f2));
    } else {
      // colour-matrix-only profile: approximate camera->XYZ(D50) with neutral -> D50 white
      const cm = minv(Array.from(arr(d.ColorMatrix1)!));
      const fm: M3 = [];
      for (let i = 0; i < 3; i++) {
        const rowSum = cm[i * 3] + cm[i * 3 + 1] + cm[i * 3 + 2];
        for (let j = 0; j < 3; j++) fm.push(cm[i * 3 + j] * (D50[i] / rowSum));
      }
      this.fm = fm;
    }
  }

  /** ProPhoto linear (post camera matrix) in, ProPhoto linear out. */
  render(pp: Float64Array, tone = true): Float64Array {
    const out = new Float64Array(pp.length);
    const hsv = [0, 0, 0];
    for (let i = 0; i < pp.length; i += 3) {
      rgb2hsv(Math.max(pp[i], 0), Math.max(pp[i + 1], 0), Math.max(pp[i + 2], 0), hsv);
      hsdApply(this.hsm, this.hsmDims, hsv, this.hsmSrgb);
      hsv2rgb(hsv[0], Math.min(Math.max(hsv[1], 0), 1), Math.max(hsv[2], 0), out, i);
      for (let c = 0; c < 3; c++) out[i + c] = Math.max(out[i + c], 0);
      if (this.look) {
        rgb2hsv(Math.min(out[i], 1), Math.min(out[i + 1], 1), Math.min(out[i + 2], 1), hsv);
        hsdApply(this.look, this.lookDims, hsv, this.lookSrgb);
        hsv2rgb(hsv[0], Math.min(Math.max(hsv[1], 0), 1), Math.min(Math.max(hsv[2], 0), 1), out, i);
      }
      if (tone) rgbTone(out, i, this.cx, this.cy);
    }
    return out;
  }
}
