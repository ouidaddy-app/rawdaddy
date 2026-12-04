/**
 * RAW tone: the first steps of an edit, done on 16-bit linear sensor data instead of the 8-bit
 * picture. White balance, exposure, highlights, shadows, whites and blacks run here, with all the
 * headroom the sensor recorded, then the result is rolled off smoothly into the 8-bit picture the
 * rest of the pipeline edits. That is what lets Highlights bring back a sky the camera JPEG clips.
 *
 * Pure functions on typed arrays: safe in workers and tests.
 */
import { neutral, type EditParams } from "../edit/model";

/** The adjustments RAW photos take from linear data (and that the colour LUT then skips). */
/** What RAW photos take from the 16-bit data: tone, white balance and noise reduction. */
export const RAW_TONE_KEYS = ["temp", "tint", "exposure", "highlights", "shadows", "whites", "blacks", "noise", "colorNoise"] as const;
export type RawTone = Pick<EditParams, (typeof RAW_TONE_KEYS)[number]>;

export const toneOf = (p: RawTone): RawTone => ({ temp: p.temp, tint: p.tint, exposure: p.exposure, highlights: p.highlights, shadows: p.shadows, whites: p.whites, blacks: p.blacks, noise: p.noise, colorNoise: p.colorNoise });
export const toneKey = (p: RawTone) => RAW_TONE_KEYS.map((k) => p[k]).join("|");

/** The parameters the colour LUT gets for a RAW photo: the tone steps already happened. */
export function lutParamsForRaw(p: EditParams): EditParams {
  const n = neutral();
  return { ...p, temp: n.temp, tint: n.tint, exposure: n.exposure, highlights: n.highlights, shadows: n.shadows, whites: n.whites, blacks: n.blacks };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const enc = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/**
 * A baseline exposure, the way LibRaw's auto-brightness picks one: scale so the brightest 1 % of
 * pixels reach white. Here they reach the shoulder instead of being clipped.
 */
export function autoScale(lin: Uint16Array, threshold = 0.01): number {
  const hist = [new Uint32Array(8192), new Uint32Array(8192), new Uint32Array(8192)];
  const n = lin.length / 3;
  const step = n > 4e6 ? 3 : 1;
  for (let i = 0; i < lin.length; i += 3 * step) {
    hist[0][lin[i] >> 3]++;
    hist[1][lin[i + 1] >> 3]++;
    hist[2][lin[i + 2] >> 3]++;
  }
  const perc = (n / step) * threshold;
  let white = 32;
  for (let c = 0; c < 3; c++) {
    let total = 0, v = 8192;
    while (--v > 32) if ((total += hist[c][v]) > perc) break;
    if (v > white) white = v;
  }
  return Math.min(16, Math.max(0.5, 8192 / white));
}

/**
 * Highlights and shadows as a gain on luminance: they bend the curve in stops around middle grey,
 * so −100 highlights brings values far above white back into range. Working on luminance (and
 * scaling the three channels together) keeps colours: a bright yellow sign stays yellow.
 */
export function hsGain(t: Pick<RawTone, "highlights" | "shadows">): (y: number) => number {
  const h = t.highlights / 100, s = t.shadows / 100;
  if (!h && !s) return () => 1;
  // highlights bend values above a knee (bright tones and everything past white), shadows below one
  const KH = 0.4, KS = 0.12;
  const eh = 1 + (h < 0 ? 0.42 : 0.25) * h, es = 1 - 0.45 * s;
  return (y) => {
    if (y <= 0) return 1;
    let v = y;
    if (h && y > KH) v = KH * (y / KH) ** (1 + (eh - 1) * smooth(KH, 2 * KH, y));
    else if (s && y < KS) v = KS * (y / KS) ** (1 + (es - 1) * (1 - smooth(KS / 6, KS, y)));
    return v / y;
  };
}

/** Display-linear 0..1 from scene-linear v (1 = the baseline white): whites, the shoulder, blacks. */
export function toneCurve(t: RawTone): (v: number) => number {
  const h = t.highlights / 100, w = t.whites / 100, b = t.blacks / 100;
  const white = 2 ** (-w * 0.7);
  const S = 0.85 + (h < 0 ? 0.15 * h : 0.08 * h);
  const crush = b < 0 ? -b * 0.03 : 0, raise = b > 0 ? b * 0.025 : 0;
  return (x) => {
    const v = x / white;
    let y = v <= S ? v : S + (1 - S) * (1 - Math.exp(-(v - S) / (1 - S)));
    if (crush) y = Math.max(0, (y - crush) / (1 - crush));
    if (raise) y = y + raise * (1 - y) * (1 - smooth(0, 0.3, y));
    return clamp01(y);
  };
}

/** White balance as linear channel gains, the same scale as the colour LUT uses (luminance kept). */
export function wbGains(t: Pick<RawTone, "temp" | "tint">): [number, number, number] {
  const kr = 0.00795 * (t.temp + t.tint), kb = 0.00795 * (t.tint - t.temp);
  const gr = 2 ** kr, gb = 2 ** kb;
  const norm = 0.2126 * gr + 0.7152 + 0.0722 * gb;
  return [gr / norm, 1 / norm, gb / norm];
}

// lookup tables: 0..1 in fine steps (8 bits need them in the shadows), then 1..32 in coarse ones
const FINE = 65536, COARSE = 4096, VMAX = 32;
const slot = (v: number) => (v < 1 ? (v * (FINE - 1)) | 0 : FINE + Math.min(COARSE - 1, ((v - 1) * ((COARSE - 1) / (VMAX - 1))) | 0));
const valueAt = (i: number) => (i < FINE ? i / (FINE - 1) : 1 + ((i - FINE) * (VMAX - 1)) / (COARSE - 1));

/** Everything a tone needs, as lookup tables (built in a few milliseconds). */
function tables(t: RawTone, scale: number) {
  const g = wbGains(t), k = (scale * 2 ** t.exposure) / 65535;
  const lin = [0, 1, 2].map((c) => {
    const a = new Float32Array(65536), kc = k * g[c];
    for (let i = 0; i < 65536; i++) a[i] = i * kc;
    return a;
  });
  const hs = hsGain(t), flat = !t.highlights && !t.shadows;
  const gain = new Float32Array(flat ? 1 : FINE + COARSE);
  if (!flat) for (let i = 0; i < gain.length; i++) gain[i] = hs(valueAt(i));
  const f = toneCurve(t), enc8 = new Uint8Array(FINE + COARSE);
  for (let i = 0; i < enc8.length; i++) enc8[i] = Math.round(enc(f(valueAt(i))) * 255);
  return { lin, gain, flat, enc8 };
}

/** The 8-bit RGBA picture of linear RGB data with a RAW tone applied. */
export function rawBase(lin: Uint16Array, width: number, height: number, t: RawTone, scale: number, out?: Uint8ClampedArray): Uint8ClampedArray {
  const { lin: L, gain, flat, enc8 } = tables(t, scale);
  const [lr, lg, lb] = L;
  const px = out ?? new Uint8ClampedArray(width * height * 4);
  for (let i = 0, j = 0; j < px.length; i += 3, j += 4) {
    let r = lr[lin[i]], g = lg[lin[i + 1]], b = lb[lin[i + 2]];
    if (!flat) {
      const m = gain[slot(0.2126 * r + 0.7152 * g + 0.0722 * b)];
      r *= m;
      g *= m;
      b *= m;
    }
    px[j] = enc8[slot(r)];
    px[j + 1] = enc8[slot(g)];
    px[j + 2] = enc8[slot(b)];
    px[j + 3] = 255;
  }
  return px;
}

/** Linear RGB scaled down to at most maxSide on its long side (area average). */
export function shrinkLinear(lin: Uint16Array, w: number, h: number, maxSide: number): { lin: Uint16Array; width: number; height: number } {
  const s = Math.max(w, h) / maxSide;
  if (s <= 1) return { lin, width: w, height: h };
  const W = Math.max(1, Math.round(w / s)), H = Math.max(1, Math.round(h / s));
  const out = new Uint16Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    const y0 = Math.floor((y * h) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / H));
    for (let x = 0; x < W; x++) {
      const x0 = Math.floor((x * w) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / W));
      let r = 0, g = 0, b = 0;
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * w + x0) * 3;
        for (let xx = x0; xx < x1; xx++, i += 3) {
          r += lin[i];
          g += lin[i + 1];
          b += lin[i + 2];
        }
      }
      const n = (y1 - y0) * (x1 - x0), o = (y * W + x) * 3;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
    }
  }
  return { lin: out, width: W, height: H };
}
