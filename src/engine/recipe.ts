/**
 * Fujifilm recipe starting point, read from a LUT ([r][g][b][c], n^3, sRGB-encoded in and out).
 *
 * A LUT and an in-camera recipe aren't the same thing: a film simulation is a whole colour model,
 * and grain, clarity or vignetting aren't in a LUT at all. What a LUT does show clearly is its
 * white balance cast, its tone curve and its saturation, and those map onto recipe settings.
 * The numbers below are rules of thumb (one white-balance shift step taken as about 2.5 % channel
 * gain, one tone step as about 0.02 of brightness, one colour step as about 7 % saturation), so
 * the result is a starting point to fine-tune by eye, which the page says.
 */

export type FilmSim = "Provia" | "Velvia" | "Astia" | "Classic Chrome" | "Classic Neg." | "Eterna" | "Acros";

export interface Recipe {
  sim: FilmSim;
  /** why that simulation: a short code the page turns into words */
  why: "mono" | "muted" | "warm-muted" | "flat" | "vivid" | "soft" | "neutral";
  wbRed: number;
  wbBlue: number;
  highlight: number;
  shadow: number;
  color: number;
  /** the LUT lifts its blacks (a faded look the camera can't do) */
  fadedBlacks: boolean;
  /** monochrome look with a colour tone */
  toned: "warm" | "cool" | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const half = (v: number) => Math.round(v * 2) / 2 || 0; // no -0
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luma = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

function sample(lut: ArrayLike<number>, n: number, r: number, g: number, b: number): number[] {
  const m = n - 1;
  const pr = r * m, pg = g * m, pb = b * m;
  const r0 = Math.min(Math.floor(pr), m - 1), g0 = Math.min(Math.floor(pg), m - 1), b0 = Math.min(Math.floor(pb), m - 1);
  const fr = pr - r0, fg = pg - g0, fb = pb - b0;
  const out = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const at = (ri: number, gi: number, bi: number) => lut[((ri * n + gi) * n + bi) * 3 + c];
    const c00 = at(r0, g0, b0) * (1 - fr) + at(r0 + 1, g0, b0) * fr;
    const c10 = at(r0, g0 + 1, b0) * (1 - fr) + at(r0 + 1, g0 + 1, b0) * fr;
    const c01 = at(r0, g0, b0 + 1) * (1 - fr) + at(r0 + 1, g0, b0 + 1) * fr;
    const c11 = at(r0, g0 + 1, b0 + 1) * (1 - fr) + at(r0 + 1, g0 + 1, b0 + 1) * fr;
    out[c] = (c00 * (1 - fg) + c10 * fg) * (1 - fb) + (c01 * (1 - fg) + c11 * fg) * fb;
  }
  return out;
}

const sat = (c: number[]) => {
  const mx = Math.max(...c), mn = Math.min(...c);
  return mx > 1e-6 ? (mx - mn) / mx : 0;
};

function hsvToRgb(h: number, s: number, v: number): number[] {
  const f = (k: number) => {
    const x = (k + h * 6) % 6;
    return v - v * s * Math.max(0, Math.min(x, 4 - x, 1));
  };
  return [f(5), f(3), f(1)];
}

export function recipeFromLut(lut: ArrayLike<number>, n: number): Recipe {
  // white balance: the grey axis through the midtones, in linear light
  let lr = 0, lb = 0, k = 0;
  for (let v = 0.3; v <= 0.701; v += 0.05) {
    const o = sample(lut, n, v, v, v).map(lin);
    if (o[1] < 1e-4) continue;
    lr += Math.log(o[0] / o[1]);
    lb += Math.log(o[2] / o[1]);
    k++;
  }
  const step = Math.log(1.025);
  const wbRed = clamp(Math.round(k ? lr / k / step : 0), -9, 9);
  const wbBlue = clamp(Math.round(k ? lb / k / step : 0), -9, 9);

  // tone: brightness of the grey axis against no change
  const y = (v: number) => luma(sample(lut, n, v, v, v));
  const shadow = clamp(half(-(y(0.2) - 0.2) / 0.02), -2, 4);
  const highlight = clamp(half((y(0.85) - 0.85) / 0.02), -2, 4);
  const fadedBlacks = y(0) > 0.04;

  // colour: how saturation changes across the hue wheel
  let ratio = 0, outSat = 0, m = 0;
  for (let h = 0; h < 1; h += 1 / 24) {
    const input = hsvToRgb(h, 0.6, 0.75);
    const o = sample(lut, n, input[0], input[1], input[2]);
    ratio += sat(o) / sat(input);
    outSat += sat(o);
    m++;
  }
  ratio /= m;
  outSat /= m;
  // black and white, toned or not: almost all of the input saturation is gone
  const mono = outSat < 0.06 || ratio < 0.3;
  const color = mono ? 0 : clamp(Math.round((ratio - 1) / 0.07), -4, 4);

  const contrast = y(0.85) - y(0.2); // 0.65 = unchanged
  let sim: FilmSim, why: Recipe["why"];
  if (mono) [sim, why] = ["Acros", "mono"];
  else if (ratio < 0.8 && wbRed >= 2) [sim, why] = ["Classic Neg.", "warm-muted"];
  else if (ratio < 0.8 && contrast < 0.55) [sim, why] = ["Eterna", "flat"];
  else if (ratio < 0.88) [sim, why] = ["Classic Chrome", "muted"];
  else if (ratio > 1.15) [sim, why] = ["Velvia", "vivid"];
  else if (contrast < 0.6) [sim, why] = ["Astia", "soft"];
  else [sim, why] = ["Provia", "neutral"];

  const g = sample(lut, n, 0.5, 0.5, 0.5);
  const toned = mono && Math.abs(g[0] - g[2]) > 0.015 ? (g[0] > g[2] ? "warm" : "cool") : null;

  return { sim, why, wbRed: mono ? 0 : wbRed, wbBlue: mono ? 0 : wbBlue, highlight, shadow, color, fadedBlacks, toned };
}
