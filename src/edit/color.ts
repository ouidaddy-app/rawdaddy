/**
 * Colour rendering: every per-pixel adjustment of an edit as one function on sRGB values, and that
 * function baked into a 3D LUT. The editor applies the LUT (fast, and identical to the .cube you
 * export), then the spatial effects in spatial.ts.
 *
 * Order, close to Camera Raw's: white balance and exposure in linear light; then the tone sliders,
 * parametric curve and point curves; then vibrance, saturation, the colour mixer (or the black and
 * white mixer), and colour grading.
 *
 * Highlights, shadows, whites and blacks are global tone shapes here. Lightroom's are local (they
 * look at neighbouring pixels), so strong values look close, not identical. The HSL and grading
 * maths follow Fuji Recipe Converter (MIT, sadziu), which RAWDaddy's Fuji Studio is based on.
 */
import { BAND_HUES, isLine, type Calib, type EditParams, type Point, type Tint } from "./model";

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** A soft bump on [a, b]: 0 at both ends, 1 in the middle. */
const bump = (a: number, b: number, x: number) => (x <= a || x >= b ? 0 : Math.sin((Math.PI * (x - a)) / (b - a)) ** 2);

/** Monotone cubic interpolation (Fritsch-Carlson) through points, x ascending. */
export function monotoneCurve(pts: [number, number][]): (x: number) => number {
  const n = pts.length;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const d: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m.push(d[0]);
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let k = 0;
    while (x > xs[k + 1]) k++;
    const h = xs[k + 1] - xs[k], u = (x - xs[k]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * ys[k] + (u3 - 2 * u2 + u) * h * m[k] + (-2 * u3 + 3 * u2) * ys[k + 1] + (u3 - u2) * h * m[k + 1];
  };
}

const TABLE = 4096;

/** A 0..1 point curve (from 0..255 points) as a lookup table. */
function curveTable(c: Point[]): Float32Array | null {
  if (isLine(c)) return null;
  const f = monotoneCurve(c.map(([x, y]) => [x / 255, y / 255]));
  const t = new Float32Array(TABLE);
  for (let i = 0; i < TABLE; i++) t[i] = clamp01(f(i / (TABLE - 1)));
  return t;
}
const look = (t: Float32Array, v: number) => {
  const x = clamp01(v) * (TABLE - 1), i = Math.min(TABLE - 2, x | 0), f = x - i;
  return t[i] + (t[i + 1] - t[i]) * f;
};

/** The tone sliders, parametric curve and master point curve, as one monotone table. */
export function toneTable(p: EditParams): Float32Array | null {
  const pc = p.parametric;
  const sliders =
    p.contrast || p.highlights || p.shadows || p.whites || p.blacks || pc.shadows || pc.darks || pc.lights || pc.highlights;
  const master = curveTable(p.curve);
  if (!sliders && !master) return null;
  const [s1, s2, s3] = pc.splits.map((v) => v / 100);
  const t = new Float32Array(TABLE);
  const c = p.contrast / 100;
  for (let i = 0; i < TABLE; i++) {
    const x = i / (TABLE - 1);
    let y = x;
    // contrast: an S around the middle (or its inverse, flatter, when negative)
    const s = x * x * (3 - 2 * x);
    y += c >= 0 ? (s - x) * c * 0.9 : (x - s) * -c * 0.75;
    // the four tone sliders: highlights and shadows reshape inside the range, whites and blacks move its ends
    y += (p.highlights / 100) * 0.16 * bump(0.42, 1.02, x);
    y += (p.shadows / 100) * 0.16 * bump(-0.02, 0.58, x);
    y += (p.whites / 100) * 0.12 * smooth(0.5, 1, x);
    y += (p.blacks / 100) * 0.1 * (1 - smooth(0, 0.42, x));
    // parametric curve regions
    y += (pc.shadows / 100) * 0.12 * bump(-0.02, s2, x) * (x < s1 ? 1 : 1 - smooth(s1, s2, x) * 0.5);
    y += (pc.darks / 100) * 0.12 * bump(s1 * 0.4, s2 + (s3 - s2) * 0.6, x);
    y += (pc.lights / 100) * 0.12 * bump(s2 - (s2 - s1) * 0.6, 1 - (1 - s3) * 0.4, x);
    y += (pc.highlights / 100) * 0.12 * bump(s2, 1.02, x);
    t[i] = y;
  }
  // keep it monotone and inside 0..1, so no tone ever reverses
  for (let i = 0; i < TABLE; i++) t[i] = clamp01(Math.max(t[i], i ? t[i - 1] : 0));
  if (master) for (let i = 0; i < TABLE; i++) t[i] = look(master, t[i]);
  return t;
}

/* ---------- colour helpers ---------- */

function hueOf(r: number, g: number, b: number, max: number, min: number) {
  const c = max - min;
  if (c < 1e-9) return 0;
  let h = max === r ? ((g - b) / c) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}
const HUES = [...BAND_HUES, 360];
/** A per-band value at any hue, interpolated between band centres. */
function bandAt(arr: number[], h: number) {
  for (let i = 0; i < 8; i++) {
    if (h <= HUES[i + 1]) {
      const t = (h - HUES[i]) / (HUES[i + 1] - HUES[i]);
      return arr[i] + (arr[(i + 1) % 8] - arr[i]) * t;
    }
  }
  return arr[0];
}
/** A colour offset with zero luminance, for toning. */
function tintVector(hueDeg: number): [number, number, number] {
  const h = (((hueDeg % 360) + 360) % 360) / 60, x = 1 - Math.abs((h % 2) - 1);
  const rgb: [number, number, number] =
    h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x];
  const y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return [rgb[0] - y, rgb[1] - y, rgb[2] - y];
}
const any = (a: number[]) => a.some((v) => v !== 0);
const active = (t: Tint) => t.s !== 0 || t.l !== 0;

export type Transform = (r: number, g: number, b: number, out: Float32Array | number[]) => void;

/** Every per-pixel adjustment of p, as one function on gamma-encoded 0..1 RGB. */
/**
 * Camera calibration, Lightroom's way of shifting a camera's primaries: in linear light, the red,
 * green and blue primaries are each turned around the grey axis (hue, ±100 ≈ ±25°) and pushed
 * towards or away from grey (saturation, ±100 ≈ ×1.6 / ×0.4), the three making a 3 × 3 matrix
 * whose rows are scaled so white stays white. Shadow tint moves the shadows between green (−) and
 * magenta (+). An approximation: Lightroom applies these to the camera's own colour matrix.
 */
export function calibration(c: Calib | undefined): ((r: number, g: number, b: number) => [number, number, number]) | null {
  if (!c || Object.values(c).every((v) => !v)) return null;
  const SQ3 = Math.sqrt(1 / 3);
  const col = (e: [number, number, number], hue: number, sat: number): [number, number, number] => {
    const a = ((hue / 100) * 25 * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a), o = (1 - cs) / 3, s3 = SQ3 * sn;
    let [r, g, b] = [e[0] * (cs + o) + e[1] * (o - s3) + e[2] * (o + s3), e[0] * (o + s3) + e[1] * (cs + o) + e[2] * (o - s3), e[0] * (o - s3) + e[1] * (o + s3) + e[2] * (cs + o)];
    const k = 1 + (sat / 100) * 0.6, m = (r + g + b) / 3;
    r = m + (r - m) * k;
    g = m + (g - m) * k;
    b = m + (b - m) * k;
    return [r, g, b];
  };
  const R = col([1, 0, 0], c.redHue, c.redSat), G = col([0, 1, 0], c.greenHue, c.greenSat), B = col([0, 0, 1], c.blueHue, c.blueSat);
  // M = [R G B] as columns; rows scaled so M · (1, 1, 1) = (1, 1, 1)
  const M = [0, 1, 2].map((i) => [R[i], G[i], B[i]]);
  for (const row of M) {
    const s = row[0] + row[1] + row[2];
    if (Math.abs(s) > 1e-6) for (let j = 0; j < 3; j++) row[j] /= s;
  }
  const t = (c.shadowTint / 100) * 0.12;
  return (r, g, b) => {
    let R2 = M[0][0] * r + M[0][1] * g + M[0][2] * b, G2 = M[1][0] * r + M[1][1] * g + M[1][2] * b, B2 = M[2][0] * r + M[2][1] * g + M[2][2] * b;
    if (t) {
      // green out (magenta) or in, weighted to the shadows
      const y = Math.max(0, Math.min(1, 0.2126 * R2 + 0.7152 * G2 + 0.0722 * B2));
      const w = (1 - Math.sqrt(y)) ** 2;
      G2 *= 1 - t * w;
      const lift = (t * w * G2) / 2;
      R2 += lift * 0.5;
      B2 += lift * 0.5;
    }
    return [R2, G2, B2];
  };
}

export function colorTransform(p: EditParams): Transform {
  // white balance as linear channel gains (one unit ≈ 0.8 % of a stop), luminance kept
  const kr = 0.00795 * (p.temp + p.tint), kb = 0.00795 * (p.tint - p.temp);
  let gr = 2 ** kr, gg = 1, gb = 2 ** kb;
  const norm = 0.2126 * gr + 0.7152 * gg + 0.0722 * gb;
  gr /= norm;
  gg /= norm;
  gb /= norm;
  const ev = 2 ** p.exposure;
  const cal = calibration(p.calib);
  const linear = p.temp !== 0 || p.tint !== 0 || p.exposure !== 0 || !!cal;

  const tone = toneTable(p);
  const cr = curveTable(p.curveR), cg = curveTable(p.curveG), cb = curveTable(p.curveB);

  const satK = 1 + p.saturation / 100;
  const vib = p.vibrance / 100;
  const hasHue = any(p.hue), hasSat = any(p.sat), hasLum = any(p.lum), hasMix = any(p.grayMix);
  const SQ3 = Math.sqrt(1 / 3);

  const G = p.grade;
  const gS = active(G.shadows), gM = active(G.midtones), gH = active(G.highlights), gG = active(G.global);
  const tS = tintVector(G.shadows.h), tM = tintVector(G.midtones.h), tH = tintVector(G.highlights.h), tG = tintVector(G.global.h);
  const KS = (G.shadows.s / 100) * 0.24, KM = (G.midtones.s / 100) * 0.2, KH = (G.highlights.s / 100) * 0.24, KG = (G.global.s / 100) * 0.2;
  const bal = G.balance / 200; // shifts where shadows end and highlights begin
  const blend = 0.6 + (G.blending / 100) * 0.8; // wider overlap as blending rises

  return (r, g, b, out) => {
    if (linear) {
      let lr = toLinear(r), lg = toLinear(g), lb = toLinear(b);
      if (cal) [lr, lg, lb] = cal(lr, lg, lb);
      r = toGamma(Math.min(1, Math.max(0, lr * gr * ev)));
      g = toGamma(Math.min(1, Math.max(0, lg * gg * ev)));
      b = toGamma(Math.min(1, Math.max(0, lb * gb * ev)));
    }
    if (tone) {
      r = look(tone, r);
      g = look(tone, g);
      b = look(tone, b);
    }
    if (cr) r = look(cr, r);
    if (cg) g = look(cg, g);
    if (cb) b = look(cb, b);

    let max = Math.max(r, g, b), min = Math.min(r, g, b);
    let c = max - min;
    let y = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    if (p.mono) {
      if (hasMix && c > 1e-6) {
        const h = hueOf(r, g, b, max, min);
        y = clamp01(y * (1 + (bandAt(p.grayMix, h) / 100) * 0.9 * Math.min(1, c * 1.6)));
      }
      r = g = b = y;
    } else if (c > 1e-6) {
      const h = hueOf(r, g, b, max, min);
      if (hasHue) {
        // rotate the colour around the grey axis: ±100 is about ±30 degrees
        const a = ((bandAt(p.hue, h) * 0.3) * Math.PI) / 180;
        const cs = Math.cos(a), sn = Math.sin(a), o = (1 - cs) / 3, s3 = SQ3 * sn;
        const r2 = r * (cs + o) + g * (o - s3) + b * (o + s3);
        const g2 = r * (o + s3) + g * (cs + o) + b * (o - s3);
        const b2 = r * (o - s3) + g * (o + s3) + b * (cs + o);
        r = r2;
        g = g2;
        b = b2;
        y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      let k = satK * (hasSat ? Math.max(0, 1 + bandAt(p.sat, h) / 100) : 1);
      if (vib) {
        // vibrance favours colours that aren't saturated yet
        const s0 = max > 1e-6 ? c / max : 0;
        k *= 1 + vib * (vib > 0 ? (1 - s0) * 0.9 : 0.8);
      }
      if (k !== 1) {
        r = y + (r - y) * k;
        g = y + (g - y) * k;
        b = y + (b - y) * k;
      }
      if (hasLum) {
        const l = 1 + (bandAt(p.lum, h) / 100) * 0.9 * Math.min(1, c * 1.6);
        r *= l;
        g *= l;
        b *= l;
      }
    } else if (satK !== 1) {
      r = y + (r - y) * satK;
      g = y + (g - y) * satK;
      b = y + (b - y) * satK;
    }

    if (gS || gM || gH || gG) {
      y = clamp01(0.2126 * r + 0.7152 * g + 0.0722 * b);
      const yb = clamp01(y - bal);
      const wS = (1 - yb) ** (2 / blend), wH = yb ** (2 / blend), wM = 4 * y * (1 - y), wG = 1;
      let dr = 0, dg = 0, db = 0, dl = 0;
      if (gS) {
        dr += tS[0] * wS * KS; dg += tS[1] * wS * KS; db += tS[2] * wS * KS;
        dl += (G.shadows.l / 100) * 0.12 * wS;
      }
      if (gM) {
        dr += tM[0] * wM * KM; dg += tM[1] * wM * KM; db += tM[2] * wM * KM;
        dl += (G.midtones.l / 100) * 0.12 * wM;
      }
      if (gH) {
        dr += tH[0] * wH * KH; dg += tH[1] * wH * KH; db += tH[2] * wH * KH;
        dl += (G.highlights.l / 100) * 0.12 * wH;
      }
      if (gG) {
        dr += tG[0] * wG * KG; dg += tG[1] * wG * KG; db += tG[2] * wG * KG;
        dl += (G.global.l / 100) * 0.1;
      }
      r += dr + dl;
      g += dg + dl;
      b += db + dl;
    }
    out[0] = clamp01(r);
    out[1] = clamp01(g);
    out[2] = clamp01(b);
  };
}

/** The colour part of an edit as an n³ 3D LUT, laid out [r][g][b][c] like the rest of RAWDaddy. */
export function bakeLut(p: EditParams, n = 33): Float32Array {
  const f = colorTransform(p);
  const lut = new Float32Array(n * n * n * 3);
  const out = new Float32Array(3);
  const s = 1 / (n - 1);
  let o = 0;
  for (let r = 0; r < n; r++)
    for (let g = 0; g < n; g++)
      for (let b = 0; b < n; b++) {
        f(r * s, g * s, b * s, out);
        lut[o++] = out[0];
        lut[o++] = out[1];
        lut[o++] = out[2];
      }
  return lut;
}

/** A stable key for the colour part of an edit, to reuse a baked LUT. */
export function colorKey(p: EditParams): string {
  const { temp, tint, exposure, contrast, highlights, shadows, whites, blacks, vibrance, saturation, hue, sat, lum, mono, grayMix, parametric, curve, curveR, curveG, curveB, grade, calib } = p;
  return JSON.stringify([temp, tint, exposure, contrast, highlights, shadows, whites, blacks, vibrance, saturation, hue, sat, lum, mono, grayMix, parametric, curve, curveR, curveG, curveB, grade, calib]);
}
