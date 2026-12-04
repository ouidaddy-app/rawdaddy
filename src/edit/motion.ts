/**
 * Motion blur: pan (streaks along a direction), zoom (out from a point) and spin (around it), on the
 * whole photo or limited to a mask, typically outside a brushed subject that stays sharp.
 *
 * Pan: the picture is cut into straight digital lines along the direction (every pixel on exactly
 * one), and each line is filtered with a running sum, so the cost doesn't depend on the length of
 * the streaks. The filter is an even box, or, with Trail, a one-sided streak that fades
 * exponentially (a truncated geometric sum, also kept by recursion).
 *
 * Zoom and spin: recursive doubling. Each pass averages the picture with a copy of itself scaled
 * (zoom) or turned (spin) about the centre by twice the previous pass's step, so n passes average
 * 2ⁿ evenly spaced copies for the cost of n resamplings. Steps stay around a pixel at the far
 * corners, so there are no ghost copies, whatever the size of the picture.
 *
 * With a mask, the blur is "normalised": what is blurred is the colour times the mask's weight,
 * divided by the blurred weight, so a sharp subject doesn't smear into the streaks around it.
 * Lengths are relative to the whole frame, so the preview and the full-size export match; with
 * `at`, the picture is a window of the frame (the 100 % loupe), rendered with a margin.
 */
import type { Motion } from "./model";

export const hasMotion = (m: Motion | undefined): m is Motion => !!m && m.amount > 0;

interface Frame {
  ox: number;
  oy: number;
  fullW: number;
  fullH: number;
}

/** The blur's sizes for a frame: pan length, zoom factor, spin angle. */
function sizes(m: Motion, fullW: number, fullH: number) {
  const a = m.amount / 100;
  return {
    L: a * 0.12 * Math.min(fullW, fullH),
    F: 1 + 0.4 * a,
    theta: (a * 30 * Math.PI) / 180,
    cx: m.x * fullW,
    cy: m.y * fullH,
  };
}

/**
 * How far (in pixels of the frame) the blur reaches from a window: the margin a window needs so its
 * edges are blurred like the rest. For zoom and spin it grows with the distance from the centre.
 */
export function motionReach(m: Motion, fullW: number, fullH: number, win: { x: number; y: number; w: number; h: number }): number {
  if (!hasMotion(m)) return 0;
  const s = sizes(m, fullW, fullH);
  if (m.kind === "pan") return Math.ceil(s.L) + 1;
  let r = 0;
  for (const [x, y] of [
    [win.x, win.y],
    [win.x + win.w, win.y],
    [win.x, win.y + win.h],
    [win.x + win.w, win.y + win.h],
  ])
    r = Math.max(r, Math.hypot(x - s.cx, y - s.cy));
  // the doubling passes read their own intermediate copies, which reach further than the final blur
  return Math.ceil((m.kind === "zoom" ? r * (s.F - 1) : r * s.theta) + 4);
}

/* ---------- pan: running sums along digital lines ---------- */

/**
 * Pan blur of planes (w × h each), along (ux, uy) (unit, screen axes), length L px. Each line is
 * filtered with out[i] = Σₘ rᵐ · v[i + m0 + m], m = 0..M (normalised), the ends repeated.
 */
function panBlur(planes: Float32Array[], w: number, h: number, ux: number, uy: number, L: number, beta: number, centred: number, ox = 0, oy = 0) {
  // walk along x when the direction is mostly across, else along y
  const across = Math.abs(ux) >= Math.abs(uy);
  const n = across ? w : h, rows = across ? h : w;
  const a = across ? ux : uy, b = across ? uy : ux;
  const t = b / a; // sideways drift per step
  const M = Math.max(1, Math.round(L * Math.abs(a)));
  const r = Math.exp(-beta / M);
  const m0 = -Math.round((M / 2) * centred);
  const dir = a > 0 ? 1 : -1;
  const norm = r === 1 ? M + 1 : (1 - Math.pow(r, M + 1)) / (1 - r);
  const rM = Math.pow(r, M + 1), inv = 1 / norm;
  // every pixel lies on one line: line j holds (k, j + round(t·k)) for k along the walk, counted
  // from the whole frame's origin so a window is cut into the same lines as the whole picture
  const o = across ? ox : oy, base = Math.round(t * o);
  const off = new Int32Array(n);
  let mn = 0, mx = 0;
  for (let k = 0; k < n; k++) {
    off[k] = Math.round(t * (k + o)) - base;
    if (off[k] < mn) mn = off[k];
    if (off[k] > mx) mx = off[k];
  }
  const pad = M + Math.abs(m0) + 2, cap = n + 2 * pad;
  const P = new Float64Array(cap), G = new Float64Array(cap), idx = new Int32Array(n);
  for (let j = -mx; j < rows - mn; j++) {
    // the part of the line inside the picture, in the streak's direction
    let cnt = 0;
    for (let q = 0; q < n; q++) {
      const k = dir > 0 ? q : n - 1 - q;
      const sd = j + off[k];
      if (sd < 0 || sd >= rows) continue;
      idx[cnt++] = across ? sd * w + k : k * w + sd;
    }
    if (cnt < 2) continue;
    const len = cnt + 2 * pad;
    for (const v of planes) {
      const first = v[idx[0]], last = v[idx[cnt - 1]];
      for (let q = 0; q < pad; q++) P[q] = first;
      for (let i = 0; i < cnt; i++) P[pad + i] = v[idx[i]];
      for (let q = pad + cnt; q < len; q++) P[q] = last;
      // G[q] = Σₘ rᵐ P[q + m], from the far end, where everything is the end value
      let g = last * norm;
      for (let q = len - 1; q >= 0; q--) {
        g = P[q] + r * g - rM * (q + M + 1 < len ? P[q + M + 1] : last);
        G[q] = g;
      }
      for (let i = 0; i < cnt; i++) v[idx[i]] = G[pad + i + m0] * inv;
    }
  }
}

/* ---------- zoom and spin: recursive doubling ---------- */

/** Scale by sc and turn by t about (cx, cy): where each pixel reads from. */
type Affine = [number, number, number, number, number, number];
const about = (cx: number, cy: number, sc: number, t: number): Affine => {
  const a = sc * Math.cos(t), b = -sc * Math.sin(t), c = sc * Math.sin(t), d = a;
  return [a, b, c, d, cx - a * cx - b * cy, cy - c * cx - d * cy];
};

/** out = (1 − k) · buf + k · buf moved (bilinear, edges repeated); k = 1 keeps the moved copy. */
function pass(buf: Float32Array, w: number, h: number, C: number, k: number, M: Affine): Float32Array {
  const out = new Float32Array(buf.length);
  const [a, b, c, d, e, f] = M;
  const W1 = w - 1, H1 = h - 1;
  for (let y = 0; y < h; y++) {
    let sx = b * y + e, sy = d * y + f;
    for (let x = 0; x < w; x++, sx += a, sy += c) {
      const X = sx < 0 ? 0 : sx > W1 ? W1 : sx, Y = sy < 0 ? 0 : sy > H1 ? H1 : sy;
      const x0 = X | 0, y0 = Y | 0, x1 = x0 < W1 ? x0 + 1 : x0, y1 = y0 < H1 ? y0 + 1 : y0, fx = X - x0, fy = Y - y0;
      const i00 = (y0 * w + x0) * C, i10 = (y0 * w + x1) * C, i01 = (y1 * w + x0) * C, i11 = (y1 * w + x1) * C, o = (y * w + x) * C;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      for (let ch = 0; ch < C; ch++) {
        const v = buf[i00 + ch] * w00 + buf[i10 + ch] * w10 + buf[i01 + ch] * w01 + buf[i11 + ch] * w11;
        out[o + ch] = k >= 1 ? v : buf[o + ch] * (1 - k) + v * k;
      }
    }
  }
  return out;
}

/**
 * Apply motion blur in place. `weights` (one per pixel, 0..1) limits it, or null for the whole
 * picture. With `at`, px is a window of a fullW × fullH frame.
 */
export function applyMotion(px: Uint8ClampedArray, w: number, h: number, m: Motion, weights: Float32Array | null, at?: Frame): void {
  if (!hasMotion(m)) return;
  const n = w * h, ox = at?.ox ?? 0, oy = at?.oy ?? 0, FW = at?.fullW ?? w, FH = at?.fullH ?? h;
  const s = sizes(m, FW, FH);
  // colour in linear light (so bright lights streak brightly), times the mask's weight, with
  // the weight itself as a fourth channel, when masked
  const lin = toLinear();
  const C = weights ? 4 : 3;
  // the result, in planes (pan) or interleaved (zoom, spin): read through stride and offsets
  let res: Float32Array[];
  let stride = 1;
  if (m.kind === "pan") {
    const planes = Array.from({ length: C }, () => new Float32Array(n));
    for (let i = 0; i < n; i++) {
      const k = weights ? weights[i] : 1;
      planes[0][i] = lin[px[i * 4]] * k;
      planes[1][i] = lin[px[i * 4 + 1]] * k;
      planes[2][i] = lin[px[i * 4 + 2]] * k;
      if (weights) planes[3][i] = k;
    }
    // streaks run along the angle (0 = moving right, 90 = up); a trail follows behind the movement
    const ux = Math.cos((m.angle * Math.PI) / 180), uy = -Math.sin((m.angle * Math.PI) / 180);
    panBlur(planes, w, h, ux, uy, s.L, (m.trail / 100) * 4, 1 - m.trail / 100, ox, oy);
    res = planes;
  } else {
    let buf: Float32Array = new Float32Array(n * C);
    for (let i = 0; i < n; i++) {
      const k = weights ? weights[i] : 1;
      for (let c = 0; c < 3; c++) buf[i * C + c] = lin[px[i * 4 + c]] * k;
      if (weights) buf[i * C + 3] = k;
    }
    // the longest move, at the far corner, sets how many doublings keep steps near a pixel
    const rmax = Math.hypot(Math.max(s.cx, FW - s.cx), Math.max(s.cy, FH - s.cy));
    const perPx = m.kind === "zoom" ? Math.log(s.F) : s.theta; // blur length per pixel from the centre
    // Long blurs are worked at half resolution (a quarter of the work: a zoom or spin streak keeps
    // little fine detail) and blended into the full-size picture where they're longer than a few
    // pixels; near the centre, where the blur is short, the full-size picture stays.
    const half = rmax * perPx >= 24;
    let sw = w, sh = h, sb = buf, so = 1;
    if (half) {
      sw = (w + 1) >> 1;
      sh = (h + 1) >> 1;
      so = 0.5;
      sb = new Float32Array(sw * sh * C);
      for (let y = 0; y < sh; y++)
        for (let x = 0; x < sw; x++) {
          const x0 = 2 * x, y0 = 2 * y, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
          for (let c = 0; c < C; c++) sb[(y * sw + x) * C + c] = (buf[(y0 * w + x0) * C + c] + buf[(y0 * w + x1) * C + c] + buf[(y1 * w + x0) * C + c] + buf[(y1 * w + x1) * C + c]) * 0.25;
        }
    }
    // the centre in these pixels (a half-size pixel's centre sits between two full-size ones)
    const cxl = (s.cx - ox) * so - (half ? 0.25 : 0), cyl = (s.cy - oy) * so - (half ? 0.25 : 0);
    const N = Math.max(1, Math.min(12, Math.ceil(Math.log2(Math.max(1, (rmax * so * perPx) / 0.75)))));
    const steps = 1 << N;
    if (m.kind === "zoom") {
      // copies scaled about the centre, from 1/√F to √F
      const lnF = Math.log(s.F);
      sb = pass(sb, sw, sh, C, 1, about(cxl, cyl, Math.exp(-lnF / 2), 0));
      for (let k = 0; k < N; k++) sb = pass(sb, sw, sh, C, 0.5, about(cxl, cyl, Math.exp((lnF * (1 << k)) / steps), 0));
    } else {
      // copies turned about the centre, from −θ/2 to θ/2
      sb = pass(sb, sw, sh, C, 1, about(cxl, cyl, 1, -s.theta / 2));
      for (let k = 0; k < N; k++) sb = pass(sb, sw, sh, C, 0.5, about(cxl, cyl, 1, (s.theta * (1 << k)) / steps));
    }
    if (!half) buf = sb;
    else {
      // back up to full size, blended in by how long the blur is there
      const fcx = s.cx - ox, fcy = s.cy - oy;
      for (let y = 0; y < h; y++) {
        const fy = Math.min(sh - 1, Math.max(0, (y - 0.5) / 2)), y0 = fy | 0, y1 = Math.min(sh - 1, y0 + 1), ay = fy - y0;
        for (let x = 0; x < w; x++) {
          const len = Math.hypot(x - fcx, y - fcy) * perPx;
          const t = Math.min(1, Math.max(0, (len - 1.5) / 2));
          const fx = Math.min(sw - 1, Math.max(0, (x - 0.5) / 2)), x0 = fx | 0, x1 = Math.min(sw - 1, x0 + 1), ax = fx - x0;
          const o = (y * w + x) * C;
          for (let c = 0; c < C; c++) {
            const a0 = sb[(y0 * sw + x0) * C + c] + (sb[(y0 * sw + x1) * C + c] - sb[(y0 * sw + x0) * C + c]) * ax;
            const a1 = sb[(y1 * sw + x0) * C + c] + (sb[(y1 * sw + x1) * C + c] - sb[(y1 * sw + x0) * C + c]) * ax;
            const v = a0 + (a1 - a0) * ay;
            if (t >= 1) buf[o + c] = v;
            else {
              // short blur here: a full-size step of the same blur would differ by under a pixel
              buf[o + c] = buf[o + c] + (v - buf[o + c]) * t;
            }
          }
        }
      }
    }
    res = [buf];
    stride = C;
  }

  // back into the picture (and to sRGB), by the mask's weight
  const R = res, one = R.length === 1;
  const get = (i: number, c: number) => (one ? R[0][i * stride + c] : R[c][i]);
  for (let i = 0; i < n; i++) {
    const k = weights ? weights[i] : 1;
    if (k < 0.002) continue;
    const norm = weights ? get(i, 3) : 1;
    if (weights && norm <= 1e-3) continue;
    const f = weights ? 1 / norm : 1, o = i * 4;
    const r0 = toSrgb(get(i, 0) * f), g0 = toSrgb(get(i, 1) * f), b0 = toSrgb(get(i, 2) * f);
    px[o] = px[o] + (r0 - px[o]) * k;
    px[o + 1] = px[o + 1] + (g0 - px[o + 1]) * k;
    px[o + 2] = px[o + 2] + (b0 - px[o + 2]) * k;
  }
}

/* ---------- sRGB ↔ linear ---------- */

let LIN: Float32Array | null = null;
/** 8-bit sRGB → linear (0..1), as a table. */
function toLinear() {
  if (!LIN) {
    LIN = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const v = i / 255;
      LIN[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }
  }
  return LIN;
}
/** Linear (0..1) → sRGB 0..255, through a table indexed by √v (fine near black, where sRGB is steep). */
const ENC = (() => {
  const t = new Float32Array(4098);
  for (let i = 0; i <= 4097; i++) {
    const v = Math.min(1, (i / 4096) ** 2);
    t[i] = 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  }
  return t;
})();
function toSrgb(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  const f = Math.sqrt(v) * 4096, i = f | 0;
  return ENC[i] + (ENC[i + 1] - ENC[i]) * (f - i);
}
