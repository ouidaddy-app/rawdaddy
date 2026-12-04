/**
 * Noise reduction for RAW photos, on the 16-bit linear data before the tone step.
 *
 * Method: a variance-stabilising square root (photon noise grows with the square root of the
 * light, so after it noise is about the same in shadows and highlights), then brightness and two
 * colour-difference channels, each split into four detail scales with the "à trous" wavelet
 * (B3 spline). Each scale is shrunk towards zero by how far it stands above that scale's noise,
 * measured on the photo itself, so the same slider position suits ISO 200 and ISO 12800.
 * Colour noise (blotches) lives in the coarser scales of the colour channels, which are worked on
 * at half resolution (four times less work; colour detail finer than that is invisible, as in a
 * JPEG); luminance noise (grain) in the finer scales of brightness, at full resolution.
 * Isolated specks (a pixel or two far from their neighbours' median), which no shrinking of
 * scales removes, are replaced by that median first.
 *
 * Works in tiles with a margin wide enough for every scale, so a 40 MP photo needs only a few
 * megabytes of working memory besides the result, and a piece of a photo (the 100 % loupe)
 * gives the same pixels as the whole picture when given the whole picture's noise levels.
 */

export interface Nr {
  /** luminance noise reduction, 0..100 */
  noise: number;
  /** colour noise reduction, 0..100 */
  colorNoise: number;
}
export const hasNr = (n: Nr) => n.noise > 0 || n.colorNoise > 0;
export const nrKey = (n: Nr) => `${n.noise}|${n.colorNoise}`;

const LEVELS = 4;
/** ≥ the reach of four scales at half resolution: 2 · 2 · (1 + 2 + 4 + 8) */
const MARGIN = 64;
const TILE = 1024;
/** standard deviation of white noise in each à trous scale (B3 spline), relative to the image's */
const WHITE = [0.89, 0.201, 0.086, 0.042];

/** The noise in each scale: brightness (full resolution), colour (half resolution). */
export interface NoiseLevels {
  y: number[];
  c: number[];
}

type Planes = [Float32Array, Float32Array, Float32Array];

/** Load an area (clamped at the photo's edges) as stabilised brightness and colour differences. */
function load(lin: Uint16Array, w: number, h: number, x0: number, y0: number, tw: number, th: number, k: number): Planes {
  const n = tw * th, Y = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  for (let y = 0; y < th; y++) {
    const sy = Math.min(h - 1, Math.max(0, y0 + y));
    for (let x = 0; x < tw; x++) {
      const sx = Math.min(w - 1, Math.max(0, x0 + x));
      const i = (sy * w + sx) * 3, j = y * tw + x;
      const r = Math.sqrt(lin[i] * k), g = Math.sqrt(lin[i + 1] * k), b = Math.sqrt(lin[i + 2] * k);
      Y[j] = (r + g + b) / 3;
      A[j] = r - g;
      B[j] = b - g;
    }
  }
  return [Y, A, B];
}

/**
 * Specks: a pixel further than t from the median of its 3 × 3 neighbourhood takes that median.
 * Most pixels are passed over after one comparison with the mean of their four neighbours.
 */
function despeckle(P: Float32Array, w: number, h: number, t: number) {
  const src = Float32Array.from(P), pre = t * 0.6;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1, j = y * w + 1; x < w - 1; x++, j++) {
      const v = src[j], m4 = (src[j - 1] + src[j + 1] + src[j - w] + src[j + w]) * 0.25;
      if (v - m4 < pre && m4 - v < pre) continue;
      // median of nine by a fixed network of comparisons (Paeth / Devillard)
      let p0 = src[j - w - 1], p1 = src[j - w], p2 = src[j - w + 1], p3 = src[j - 1], p4 = v, p5 = src[j + 1], p6 = src[j + w - 1], p7 = src[j + w], p8 = src[j + w + 1], q: number;
      if (p1 > p2) (q = p1), (p1 = p2), (p2 = q);
      if (p4 > p5) (q = p4), (p4 = p5), (p5 = q);
      if (p7 > p8) (q = p7), (p7 = p8), (p8 = q);
      if (p0 > p1) (q = p0), (p0 = p1), (p1 = q);
      if (p3 > p4) (q = p3), (p3 = p4), (p4 = q);
      if (p6 > p7) (q = p6), (p6 = p7), (p7 = q);
      if (p1 > p2) (q = p1), (p1 = p2), (p2 = q);
      if (p4 > p5) (q = p4), (p4 = p5), (p5 = q);
      if (p7 > p8) (q = p7), (p7 = p8), (p8 = q);
      if (p0 > p3) (q = p0), (p0 = p3), (p3 = q);
      if (p5 > p8) (q = p5), (p5 = p8), (p8 = q);
      if (p4 > p7) (q = p4), (p4 = p7), (p7 = q);
      if (p3 > p6) (q = p3), (p3 = p6), (p6 = q);
      if (p1 > p4) (q = p1), (p1 = p4), (p4 = q);
      if (p2 > p5) (q = p2), (p2 = p5), (p5 = q);
      if (p4 > p7) (q = p4), (p4 = p7), (p7 = q);
      if (p4 > p2) (q = p4), (p4 = p2), (p2 = q);
      if (p6 > p4) (q = p6), (p6 = p4), (p4 = q);
      if (p4 > p2) (q = p4), (p4 = p2), (p2 = q);
      if (v - p4 > t || p4 - v > t) P[j] = p4;
    }
}

/** Clamped neighbour indices for one scale along one axis: taps at −2, −1, +1, +2 steps. */
function taps(n: number, step: number): Int32Array[] {
  return [-2, -1, 1, 2].map((d) => {
    const a = new Int32Array(n);
    for (let i = 0; i < n; i++) a[i] = Math.min(n - 1, Math.max(0, i + d * step));
    return a;
  });
}

/** One à trous smoothing: [1 4 6 4 1] / 16 with holes, across then down (edges repeat). */
function smooth(src: Float32Array, dst: Float32Array, tmp: Float32Array, w: number, h: number, step: number) {
  const s1 = step, s2 = 2 * step;
  const [xm2, xm1, xp1, xp2] = taps(w, step), [ym2, ym1, yp1, yp2] = taps(h, step);
  const lo = Math.min(w, s2), hi = Math.max(lo, w - s2);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < lo; x++) tmp[o + x] = (6 * src[o + x] + 4 * (src[o + xm1[x]] + src[o + xp1[x]]) + src[o + xm2[x]] + src[o + xp2[x]]) * 0.0625;
    for (let x = lo, i = o + lo; x < hi; x++, i++) tmp[i] = (6 * src[i] + 4 * (src[i - s1] + src[i + s1]) + src[i - s2] + src[i + s2]) * 0.0625;
    for (let x = hi; x < w; x++) tmp[o + x] = (6 * src[o + x] + 4 * (src[o + xm1[x]] + src[o + xp1[x]]) + src[o + xm2[x]] + src[o + xp2[x]]) * 0.0625;
  }
  for (let y = 0; y < h; y++) {
    const o = y * w, a = ym1[y] * w, b = yp1[y] * w, c = ym2[y] * w, d = yp2[y] * w;
    for (let x = 0; x < w; x++) dst[o + x] = (6 * tmp[o + x] + 4 * (tmp[a + x] + tmp[b + x]) + tmp[c + x] + tmp[d + x]) * 0.0625;
  }
}

/** Shrink each detail scale of a plane, in place (a soft, Wiener-like shrink). thresholds[j] = 0 keeps a scale. */
function shrinkPlane(p: Float32Array, w: number, h: number, thresholds: number[]) {
  const n = p.length;
  let cur = Float32Array.from(p), next = new Float32Array(n);
  const tmp = new Float32Array(n), out = new Float32Array(n);
  for (let j = 0; j < LEVELS; j++) {
    smooth(cur, next, tmp, w, h, 1 << j);
    const T = thresholds[j], T2 = T * T;
    if (T > 0)
      for (let i = 0; i < n; i++) {
        const d = cur[i] - next[i], d2 = d * d;
        out[i] += (d * d2) / (d2 + T2);
      }
    else for (let i = 0; i < n; i++) out[i] += cur[i] - next[i];
    [cur, next] = [next, cur];
  }
  for (let i = 0; i < n; i++) p[i] = out[i] + cur[i];
}

/** Each scale's detail of a plane (for measuring). */
function scales(p: Float32Array, w: number, h: number): Float32Array[] {
  const n = p.length, res: Float32Array[] = [];
  let cur = Float32Array.from(p), next = new Float32Array(n);
  const tmp = new Float32Array(n);
  for (let j = 0; j < LEVELS; j++) {
    smooth(cur, next, tmp, w, h, 1 << j);
    const d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = cur[i] - next[i];
    res.push(d);
    [cur, next] = [next, cur];
  }
  return res;
}

/** Robust spread: median of |x| / 0.6745, inside a border of m pixels. */
function mad(a: Float32Array, w: number, h: number, m: number): number {
  const s = new Float32Array(Math.max(0, w - 2 * m) * Math.max(0, h - 2 * m));
  let q = 0;
  for (let y = m; y < h - m; y++) for (let x = m; x < w - m; x++) s[q++] = Math.abs(a[y * w + x]);
  s.sort();
  return s.length ? s[s.length >> 1] / 0.6745 : 0;
}

/** Half-resolution copy (2 × 2 averages) of a plane; an odd edge repeats. */
function half(p: Float32Array, w: number, h: number): { p: Float32Array; w: number; h: number } {
  const W = (w + 1) >> 1, H = (h + 1) >> 1, o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const a = 2 * y * w, b = Math.min(h - 1, 2 * y + 1) * w;
    for (let x = 0; x < W; x++) {
      const x0 = 2 * x, x1 = Math.min(w - 1, x0 + 1);
      o[y * W + x] = (p[a + x0] + p[a + x1] + p[b + x0] + p[b + x1]) * 0.25;
    }
  }
  return { p: o, w: W, h: H };
}

/** A half-resolution plane drawn back up to full resolution (bilinear). */
function up(q: Float32Array, W: number, H: number, w: number, h: number): Float32Array {
  const o = new Float32Array(w * h);
  const X0 = new Int32Array(w), X1 = new Int32Array(w), AX = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const fx = Math.min(W - 1, Math.max(0, (x - 0.5) / 2)), x0 = Math.floor(fx);
    X0[x] = x0;
    X1[x] = Math.min(W - 1, x0 + 1);
    AX[x] = fx - x0;
  }
  for (let y = 0; y < h; y++) {
    const fy = Math.min(H - 1, Math.max(0, (y - 0.5) / 2)), y0 = Math.floor(fy), ay = fy - y0;
    const r0 = y0 * W, r1 = Math.min(H - 1, y0 + 1) * W, oy = y * w;
    for (let x = 0; x < w; x++) {
      const ax = AX[x], a = q[r0 + X0[x]] + (q[r0 + X1[x]] - q[r0 + X0[x]]) * ax, b = q[r1 + X0[x]] + (q[r1 + X1[x]] - q[r1 + X0[x]]) * ax;
      o[oy + x] = a + (b - a) * ay;
    }
  }
  return o;
}

/**
 * How much noise each scale holds, measured on nine areas spread over the photo (robust median,
 * so edges and texture count little; the quieter areas decide). Coarser scales are capped by what
 * the finest one implies, allowing for demosaicing, which makes camera noise coarser than white noise.
 */
export function measureNoise(lin: Uint16Array, w: number, h: number, scale: number): NoiseLevels {
  const k = scale / 65535, S = Math.max(64, Math.min(256, w, h));
  const per: { y: number[]; c: number[] }[] = [];
  for (const fy of [0.2, 0.5, 0.8])
    for (const fx of [0.2, 0.5, 0.8]) {
      const x0 = Math.max(0, Math.round(fx * w - S / 2)), y0 = Math.max(0, Math.round(fy * h - S / 2));
      const [Y, A, B] = load(lin, w, h, x0, y0, S, S, k);
      const ha = half(A, S, S), hb = half(B, S, S);
      const sy = scales(Y, S, S).map((d) => mad(d, S, S, 16));
      const sa = scales(ha.p, ha.w, ha.h).map((d) => mad(d, ha.w, ha.h, 8));
      const sb = scales(hb.p, hb.w, hb.h).map((d) => mad(d, hb.w, hb.h, 8));
      per.push({ y: sy, c: sa.map((v, i) => (v + sb[i]) / 2) });
    }
  const pick = (f: (p: (typeof per)[number]) => number[]) =>
    Array.from({ length: LEVELS }, (_, j) => {
      const v = per.map((p) => f(p)[j]).sort((a, b) => a - b);
      return v[Math.min(v.length - 1, 2)];
    });
  const cap = (s: number[]) => {
    const base = s[0] / WHITE[0];
    return s.map((v, j) => Math.min(v, base * WHITE[j] * (j ? 4 : 1)));
  };
  return { y: cap(pick((p) => p.y)), c: cap(pick((p) => p.c)) };
}

/** Thresholds per scale for a slider position, and how far a speck must stand out. */
function thresholds(n: Nr, lv: NoiseLevels) {
  const kl = (n.noise / 100) * 2.6, kc = (n.colorNoise / 100) * 4.5;
  return {
    y: lv.y.map((s, j) => (n.noise ? s * kl * [1, 1, 0.7, 0.4][j] : 0)),
    c: lv.c.map((s, j) => (n.colorNoise ? s * kc * [1.1, 1.3, 1.4, 1.3][j] : 0)),
    // the noise itself is about the finest scale's / 0.89 (colour is worked on at half resolution)
    speckY: n.noise ? (lv.y[0] / WHITE[0]) * (3.2 - 1.2 * Math.min(1, n.noise / 60)) : 0,
    speckC: n.colorNoise ? (lv.c[0] / WHITE[0]) * (3.2 - 1.2 * Math.min(1, n.colorNoise / 40)) : 0,
  };
}
type Thresholds = ReturnType<typeof thresholds>;

/** One area, noise-reduced: stabilised brightness and colour differences (with margins). */
function processArea(lin: Uint16Array, w: number, h: number, x0: number, y0: number, tw: number, th: number, n: Nr, k: number, T: Thresholds): Planes {
  const [Y, A, B] = load(lin, w, h, x0, y0, tw, th, k);
  if (n.noise) {
    despeckle(Y, tw, th, T.speckY);
    shrinkPlane(Y, tw, th, T.y);
  }
  // the finest colour detail goes as the colour slider rises (all of it from 25 up)
  const keepFine = Math.max(0, 1 - n.colorNoise / 25);
  if (n.colorNoise)
    for (const P of [A, B]) {
      // P ← shrunk + keepFine · (P − original), with both halves drawn up in one go
      const hp = half(P, tw, th), orig = Float32Array.from(hp.p);
      despeckle(hp.p, hp.w, hp.h, T.speckC);
      shrinkPlane(hp.p, hp.w, hp.h, T.c);
      for (let i = 0; i < orig.length; i++) hp.p[i] -= keepFine * orig[i];
      const u = up(hp.p, hp.w, hp.h, tw, th);
      for (let i = 0; i < P.length; i++) P[i] = keepFine * P[i] + u[i];
    }
  return [Y, A, B];
}

/**
 * Noise reduction on linear RGB (w × h × 3, 16-bit); returns a new array. `levels` defaults to a
 * measurement of this data; pass the whole photo's when processing a piece of it.
 */
export function denoise(lin: Uint16Array, w: number, h: number, n: Nr, scale: number, levels?: NoiseLevels): Uint16Array {
  if (!hasNr(n)) return lin;
  const lv = levels ?? measureNoise(lin, w, h, scale);
  const T = thresholds(n, lv);
  const k = scale / 65535, inv = 65535 / scale;
  // Squaring a smoothed square root comes out a little dark (by the variance that was smoothed
  // away). Measure that on a few areas, as the mean brightness lost per channel, and add it back.
  const lift = [0, 0, 0], cnt = [0, 0, 0];
  const S = Math.min(192, w, h);
  for (const fy of [0.25, 0.5, 0.75])
    for (const fx of [0.25, 0.5, 0.75]) {
      const x0 = Math.max(0, Math.min(w - S, Math.round(fx * w - S / 2))), y0 = Math.max(0, Math.min(h - S, Math.round(fy * h - S / 2)));
      const tw = S + 2 * MARGIN;
      const [Y, A, B] = processArea(lin, w, h, x0 - MARGIN, y0 - MARGIN, tw, tw, n, k, T);
      for (let y = 0; y < S; y++)
        for (let x = 0; x < S; x++) {
          const i = ((y0 + y) * w + x0 + x) * 3, j = (y + MARGIN) * tw + x + MARGIN;
          const g = Y[j] - (A[j] + B[j]) / 3, o = [A[j] + g, g, B[j] + g];
          for (let c = 0; c < 3; c++) {
            const v = lin[i + c];
            if (v >= 60000) continue; // clipped highlights don't tell
            lift[c] += v * k - (o[c] > 0 ? o[c] * o[c] : 0);
            cnt[c]++;
          }
        }
    }
  for (let c = 0; c < 3; c++) lift[c] = cnt[c] ? Math.max(0, lift[c] / cnt[c]) : 0;
  const out = new Uint16Array(lin.length);
  for (let ty = 0; ty < h; ty += TILE)
    for (let tx = 0; tx < w; tx += TILE) {
      const cw = Math.min(TILE, w - tx), ch = Math.min(TILE, h - ty), tw = cw + 2 * MARGIN;
      const [Y, A, B] = processArea(lin, w, h, tx - MARGIN, ty - MARGIN, tw, ch + 2 * MARGIN, n, k, T);
      for (let y = 0; y < ch; y++)
        for (let x = 0; x < cw; x++) {
          const j = (y + MARGIN) * tw + x + MARGIN, i = ((ty + y) * w + tx + x) * 3;
          const g = Y[j] - (A[j] + B[j]) / 3, r = A[j] + g, b = B[j] + g;
          const R = ((r > 0 ? r * r : 0) + lift[0]) * inv + 0.5, G = ((g > 0 ? g * g : 0) + lift[1]) * inv + 0.5, Bv = ((b > 0 ? b * b : 0) + lift[2]) * inv + 0.5;
          out[i] = R > 65535 ? 65535 : R;
          out[i + 1] = G > 65535 ? 65535 : G;
          out[i + 2] = Bv > 65535 ? 65535 : Bv;
        }
    }
  return out;
}
