/**
 * Copy a style: colour transfer from reference photos to a 3D LUT, entirely on this device.
 *
 * Three methods, all in Oklab:
 *   - palette ("MKL"): matches the mean and full colour covariance of the reference, the linear
 *     Monge-Kantorovich solution (F. Pitié & A. Kokaram, "The linear Monge-Kantorovitch linear colour
 *     mapping for example-based colour transfer", CVMP 2007). Smooth and stable.
 *   - full look ("IDT"): iterative distribution transfer: random rotations and 1D histogram
 *     matching until the whole 3D colour distribution matches (F. Pitié, A. Kokaram, R. Dahyot,
 *     "N-dimensional probability density function transfer and its application to colour transfer",
 *     ICCV 2005). Catches non-linear looks: faded blacks, crossed curves, split tones.
 *   - pair ("MLS"): a photo and its edited version, pixel for pixel. Moving least squares fits a
 *     local affine colour map around every LUT point (Hwang, Lee, Kweon & Kim, "Probabilistic moving
 *     least squares with spatial constraints for nonlinear color transfer between images", CVIU 2019),
 *     after the approach of MLSColorTransfer (MIT, OpusGang). Copies an edit made in another app.
 *
 * Written for RAWDaddy; ReinaLook and lut-maker were studied (no code taken: neither has a licence
 * that allows reuse). Pure functions, so it runs in a worker and in tests.
 */
import { oklabToSrgb, srgbToOklab, type V3 } from "./oklab";

export type Method = "palette" | "full" | "pair";
export type Samples = Float32Array; // Oklab triples

/** Up to `max` Oklab colours from RGBA pixels, evenly spread over the image. */
export function sampleColors(px: Uint8ClampedArray, max = 40000): Samples {
  const n = px.length / 4;
  const step = Math.max(1, Math.floor(n / max));
  const out: number[] = [];
  for (let i = 0; i < n; i += step) {
    const o = i * 4;
    if (px[o + 3] < 8) continue;
    const c = srgbToOklab(px[o] / 255, px[o + 1] / 255, px[o + 2] / 255);
    out.push(c[0], c[1], c[2]);
  }
  return Float32Array.from(out);
}

/** Pairs of colours at the same pixels of two same-sized images (a photo and its edit). */
export function samplePairs(a: Uint8ClampedArray, b: Uint8ClampedArray, max = 60000): { src: Samples; dst: Samples } {
  const n = Math.min(a.length, b.length) / 4;
  const step = Math.max(1, Math.floor(n / max));
  const s: number[] = [], d: number[] = [];
  for (let i = 0; i < n; i += step) {
    const o = i * 4;
    const x = srgbToOklab(a[o] / 255, a[o + 1] / 255, a[o + 2] / 255);
    const y = srgbToOklab(b[o] / 255, b[o + 1] / 255, b[o + 2] / 255);
    s.push(...x);
    d.push(...y);
  }
  return { src: Float32Array.from(s), dst: Float32Array.from(d) };
}

/* ---------- small linear algebra ---------- */

type M3 = number[][];
const mul = (A: M3, B: M3): M3 => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const tr = (A: M3): M3 => [0, 1, 2].map((i) => [A[0][i], A[1][i], A[2][i]]);
const mv = (A: M3, v: V3): V3 => [A[0][0] * v[0] + A[0][1] * v[1] + A[0][2] * v[2], A[1][0] * v[0] + A[1][1] * v[1] + A[1][2] * v[2], A[2][0] * v[0] + A[2][1] * v[1] + A[2][2] * v[2]];

/** Eigen decomposition of a symmetric 3×3 (Jacobi). Returns vectors as columns of V. */
function eig(S: M3): { vals: V3; V: M3 } {
  const A = S.map((r) => [...r]);
  const V: M3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) off += A[p][q] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < 3; p++)
      for (let q = p + 1; q < 3; q++) {
        if (Math.abs(A[p][q]) < 1e-30) continue;
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < 3; k++) {
          const akp = A[k][p], akq = A[k][q];
          A[k][p] = c * akp - s * akq;
          A[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < 3; k++) {
          const apk = A[p][k], aqk = A[q][k];
          A[p][k] = c * apk - s * aqk;
          A[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 3; k++) {
          const vkp = V[k][p], vkq = V[k][q];
          V[k][p] = c * vkp - s * vkq;
          V[k][q] = s * vkp + c * vkq;
        }
      }
  }
  return { vals: [A[0][0], A[1][1], A[2][2]], V };
}
/** f applied to a symmetric matrix's eigenvalues. */
const fn = (S: M3, f: (x: number) => number): M3 => {
  const { vals, V } = eig(S);
  const D: M3 = [[f(vals[0]), 0, 0], [0, f(vals[1]), 0], [0, 0, f(vals[2])]];
  return mul(mul(V, D), tr(V));
};

function stats(x: Samples): { mean: V3; cov: M3 } {
  const n = x.length / 3;
  const mean: V3 = [0, 0, 0];
  for (let i = 0; i < x.length; i += 3) for (let c = 0; c < 3; c++) mean[c] += x[i + c] / n;
  const cov: M3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < x.length; i += 3)
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) cov[a][b] += ((x[i + a] - mean[a]) * (x[i + b] - mean[b])) / n;
  return { mean, cov };
}

export type Transform = (c: V3) => V3;

/* ---------- palette: linear Monge-Kantorovich ---------- */

export function paletteTransfer(src: Samples, ref: Samples): Transform {
  const s = stats(src), r = stats(ref);
  // a floor on variance keeps a near-grey source from exploding its colours
  const floor = (S: M3) => S.map((row, i) => row.map((v, j) => (i === j ? v + 2e-5 + 0.01 * (S[0][0] + S[1][1] + S[2][2]) / 3 : v)));
  const A = floor(s.cov), B = floor(r.cov);
  const Ah = fn(A, Math.sqrt), Aih = fn(A, (x) => 1 / Math.sqrt(Math.max(x, 1e-12)));
  const C = fn(mul(mul(Ah, B), Ah), (x) => Math.sqrt(Math.max(x, 0)));
  const T = mul(mul(Aih, C), Aih);
  return (c) => {
    const d = mv(T, [c[0] - s.mean[0], c[1] - s.mean[1], c[2] - s.mean[2]]);
    return [d[0] + r.mean[0], d[1] + r.mean[1], d[2] + r.mean[2]];
  };
}

/* ---------- full look: iterative distribution transfer ---------- */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
/** A random rotation (orthonormal basis via Gram-Schmidt), deterministic per seed. */
function rotation(r: () => number): M3 {
  const g = () => {
    // Box-Muller
    const u = Math.max(1e-9, r()), v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const rows: number[][] = [];
  while (rows.length < 3) {
    let v = [g(), g(), g()];
    for (const w of rows) {
      const d = v[0] * w[0] + v[1] * w[1] + v[2] * w[2];
      v = v.map((x, i) => x - d * w[i]);
    }
    const n = Math.hypot(...v);
    if (n > 1e-6) rows.push(v.map((x) => x / n));
  }
  return rows;
}

interface Step {
  R: M3;
  maps: { lo: number; hi: number; out: Float32Array }[];
}
const BINS = 256;

/** Monotone 1D map sending the distribution of `a` onto that of `b` (CDF matching). */
function matchAxis(a: Float32Array, b: Float32Array) {
  let lo = Infinity, hi = -Infinity;
  for (const v of a) (lo = Math.min(lo, v)), (hi = Math.max(hi, v));
  for (const v of b) (lo = Math.min(lo, v)), (hi = Math.max(hi, v));
  const pad = (hi - lo) * 0.02 + 1e-6;
  lo -= pad;
  hi += pad;
  const w = (hi - lo) / BINS;
  const hist = (x: Float32Array) => {
    const h = new Float64Array(BINS);
    for (const v of x) h[Math.min(BINS - 1, Math.max(0, Math.floor((v - lo) / w)))]++;
    // a light blur so sparse histograms give a smooth map
    const s = new Float64Array(BINS);
    for (let i = 0; i < BINS; i++) for (let k = -2; k <= 2; k++) s[i] += h[Math.min(BINS - 1, Math.max(0, i + k))] * [1, 4, 6, 4, 1][k + 2];
    let c = 0;
    const cdf = new Float64Array(BINS);
    for (let i = 0; i < BINS; i++) cdf[i] = c += s[i] + 1e-9;
    for (let i = 0; i < BINS; i++) cdf[i] /= c;
    return cdf;
  };
  const ca = hist(a), cb = hist(b);
  const out = new Float32Array(BINS);
  let j = 0;
  for (let i = 0; i < BINS; i++) {
    while (j < BINS - 1 && cb[j] < ca[i]) j++;
    const prev = j ? cb[j - 1] : 0;
    const f = cb[j] > prev ? (ca[i] - prev) / (cb[j] - prev) : 0;
    out[i] = lo + (j + Math.min(1, Math.max(0, f))) * w;
  }
  return { lo, hi, out };
}
const mapAt = (m: Step["maps"][number], v: number) => {
  const x = ((v - m.lo) / (m.hi - m.lo)) * BINS - 0.5;
  if (x <= 0) return m.out[0] + (v - (m.lo + 0.5 * ((m.hi - m.lo) / BINS)));
  if (x >= BINS - 1) return m.out[BINS - 1] + (v - (m.lo + (BINS - 0.5) * ((m.hi - m.lo) / BINS)));
  const i = Math.floor(x), f = x - i;
  return m.out[i] + (m.out[i + 1] - m.out[i]) * f;
};

export function fullTransfer(src: Samples, ref: Samples, iterations = 14): Transform {
  // start from the palette match, then refine the shape of the distribution
  const pre = paletteTransfer(src, ref);
  const n = src.length / 3;
  const cur = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) cur.set(pre([src[i], src[i + 1], src[i + 2]]), i);
  const r = rng(20261113);
  const steps: Step[] = [];
  const pa = new Float32Array(n), pb = new Float32Array(ref.length / 3);
  for (let it = 0; it < iterations; it++) {
    const R = rotation(r);
    const maps: Step["maps"] = [];
    for (let ax = 0; ax < 3; ax++) {
      const w = R[ax];
      for (let i = 0, k = 0; k < n; i += 3, k++) pa[k] = w[0] * cur[i] + w[1] * cur[i + 1] + w[2] * cur[i + 2];
      for (let i = 0, k = 0; k < pb.length; i += 3, k++) pb[k] = w[0] * ref[i] + w[1] * ref[i + 1] + w[2] * ref[i + 2];
      maps.push(matchAxis(pa, pb));
    }
    const step: Step = { R, maps };
    steps.push(step);
    for (let i = 0; i < cur.length; i += 3) cur.set(applyStep(step, [cur[i], cur[i + 1], cur[i + 2]]), i);
  }
  return (c) => {
    let v = pre(c);
    for (const s of steps) v = applyStep(s, v);
    return v;
  };
}
function applyStep(s: Step, v: V3): V3 {
  const p = mv(s.R, v);
  // move along each rotated axis by the matched amount (half a step, as Pitié relaxes it)
  const d: V3 = [0, 1, 2].map((ax) => (mapAt(s.maps[ax], p[ax]) - p[ax]) * 0.85) as V3;
  const back = mv(tr(s.R), d);
  return [v[0] + back[0], v[1] + back[1], v[2] + back[2]];
}

/* ---------- pair: moving least squares ---------- */

/** Solve the 4×4 system M·x = y for each of three right-hand sides (Gauss-Jordan). */
function solve4(Mx: number[][], Y: number[][]): number[][] | null {
  const A = Mx.map((r, i) => [...r, ...Y[i]]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c];
    for (let k = c; k < 7; k++) A[c][k] /= d;
    for (let r = 0; r < 4; r++) {
      if (r === c) continue;
      const f = A[r][c];
      if (f) for (let k = c; k < 7; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((r) => r.slice(4)); // 4×3: rows are [L, a, b, 1] coefficients
}

export function pairTransfer(src: Samples, dst: Samples, opts: { sigma?: number; points?: number } = {}): Transform {
  // control points: average edited colour for each occupied cell of the original's colour space
  const G = 22;
  const cells = new Map<number, { s: V3; d: V3; n: number }>();
  for (let i = 0; i < src.length; i += 3) {
    const L = src[i], a = src[i + 1], b = src[i + 2];
    const key = Math.min(G - 1, Math.max(0, Math.floor(L * G))) * G * G + Math.min(G - 1, Math.max(0, Math.floor((a + 0.4) * 1.25 * G))) * G + Math.min(G - 1, Math.max(0, Math.floor((b + 0.4) * 1.25 * G)));
    const c = cells.get(key) ?? { s: [0, 0, 0], d: [0, 0, 0], n: 0 };
    for (let k = 0; k < 3; k++) {
      c.s[k] += src[i + k];
      c.d[k] += dst[i + k];
    }
    c.n++;
    cells.set(key, c);
  }
  const pts = [...cells.values()]
    .sort((x, y) => y.n - x.n)
    .slice(0, opts.points ?? 1600)
    .map((c) => ({ p: c.s.map((v) => v / c.n) as V3, q: c.d.map((v) => v / c.n) as V3, w: Math.sqrt(c.n) }));
  const wmax = Math.max(...pts.map((p) => p.w));
  for (const p of pts) p.w /= wmax;

  // a global affine fit, the fallback far from any data
  const fit = (weights: number[], prior: number[][] | null, lambda: number) => {
    const M = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    const Y = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    pts.forEach(({ p, q }, k) => {
      const w = weights[k];
      if (w < 1e-7) return;
      const ph = [p[0], p[1], p[2], 1];
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) M[i][j] += w * ph[i] * ph[j];
        for (let j = 0; j < 3; j++) Y[i][j] += w * ph[i] * q[j];
      }
    });
    if (prior) for (let i = 0; i < 4; i++) {
      M[i][i] += lambda;
      for (let j = 0; j < 3; j++) Y[i][j] += lambda * prior[i][j];
    }
    return solve4(M, Y);
  };
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]];
  const global = fit(pts.map((p) => p.w), identity, 1e-3) ?? identity;
  const s2 = 2 * (opts.sigma ?? 0.07) ** 2;
  return (v) => {
    const w = pts.map(({ p, w }) => w * Math.exp(-((p[0] - v[0]) ** 2 + (p[1] - v[1]) ** 2 + (p[2] - v[2]) ** 2) / s2));
    const A = fit(w, global, 0.02) ?? global;
    return [0, 1, 2].map((j) => v[0] * A[0][j] + v[1] * A[1][j] + v[2] * A[2][j] + A[3][j]) as V3;
  };
}

/* ---------- the LUT ---------- */

export interface BakeOptions {
  /** 0..1: how much of the reference's brightness and contrast to take (colour always follows) */
  tone: number;
  /** 0..1 */
  strength: number;
  n?: number;
}

/** The transfer as an n³ LUT, laid out [r][g][b][c] like the rest of RAWDaddy. */
export function bakeTransfer(f: Transform, o: BakeOptions): Float32Array {
  const n = o.n ?? 33;
  const lut = new Float32Array(n ** 3 * 3);
  let i = 0;
  for (let r = 0; r < n; r++)
    for (let g = 0; g < n; g++)
      for (let b = 0; b < n; b++) {
        const R = r / (n - 1), Gg = g / (n - 1), B = b / (n - 1);
        const c = srgbToOklab(R, Gg, B);
        const t = f(c);
        const L = c[0] + (t[0] - c[0]) * o.tone;
        const out = oklabToSrgb(Math.min(1, Math.max(0, L)), t[1], t[2]);
        // store the change only; it's smoothed, then added back to the untouched colour
        lut[i++] = (out[0] - R) * o.strength;
        lut[i++] = (out[1] - Gg) * o.strength;
        lut[i++] = (out[2] - B) * o.strength;
      }
  const d = smooth(lut, n, 0.3);
  i = 0;
  for (let r = 0; r < n; r++)
    for (let g = 0; g < n; g++)
      for (let b = 0; b < n; b++) {
        d[i] = Math.min(1, Math.max(0, d[i] + r / (n - 1)));
        d[i + 1] = Math.min(1, Math.max(0, d[i + 1] + g / (n - 1)));
        d[i + 2] = Math.min(1, Math.max(0, d[i + 2] + b / (n - 1)));
        i += 3;
      }
  return d;
}

/** Blend each LUT change a little with its neighbours, so no step shows up as banding. */
function smooth(lut: Float32Array, n: number, k: number): Float32Array {
  const out = new Float32Array(lut.length);
  const at = (r: number, g: number, b: number, c: number) => lut[((Math.min(n - 1, Math.max(0, r)) * n + Math.min(n - 1, Math.max(0, g))) * n + Math.min(n - 1, Math.max(0, b))) * 3 + c];
  for (let r = 0; r < n; r++)
    for (let g = 0; g < n; g++)
      for (let b = 0; b < n; b++)
        for (let c = 0; c < 3; c++) {
          const avg = (at(r - 1, g, b, c) + at(r + 1, g, b, c) + at(r, g - 1, b, c) + at(r, g + 1, b, c) + at(r, g, b - 1, c) + at(r, g, b + 1, c)) / 6;
          const v = at(r, g, b, c);
          out[((r * n + g) * n + b) * 3 + c] = v + (avg - v) * k;
        }
  return out;
}
