/**
 * The canonical edit: one typed, versioned description of every adjustment RAWDaddy can make.
 *
 * Built-in looks, imported Lightroom presets (.xmp, .lrtemplate), Fujifilm recipes and the
 * editor's own sliders all become these values, so one renderer draws them all and one set of
 * writers exports them. Units follow Lightroom / Camera Raw (-100..100 sliders, EV for exposure,
 * 0..255 curve points) so an XMP field maps across without guessing a scale.
 *
 * Pure data and pure functions: no DOM, safe in workers and tests.
 */

import { normalizeSpots, type Spot } from "./spots";
import { normalizeMasks, type Mask } from "./masks";
import { normalizeRaw, type RawDev } from "../raw/dev";

export const EDIT_VERSION = 1;

/** Lightroom's HSL / B&W mixer bands, in its order. */
export const BANDS = ["Red", "Orange", "Yellow", "Green", "Aqua", "Blue", "Purple", "Magenta"] as const;
export type Band = (typeof BANDS)[number];
/** Centre hue of each band, degrees. */
export const BAND_HUES = [0, 30, 60, 120, 180, 240, 270, 300];

export type Point = [number, number];
export interface Tint {
  /** hue, 0..359 */
  h: number;
  /** saturation, 0..100 */
  s: number;
  /** luminance, -100..100 */
  l: number;
}

export type Aspect = "free" | "original" | "1:1" | "4:5" | "5:4" | "3:2" | "2:3" | "16:9" | "9:16";
export interface Crop {
  /** normalised to the rotated, straightened frame: 0..1 */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EditParams {
  /* white balance, relative (as Lightroom does for JPEG, PNG and other rendered files) */
  temp: number; // -100..100, + is warmer
  tint: number; // -100..100, + is more magenta
  /* light */
  exposure: number; // -5..5 EV
  contrast: number;
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
  /* presence */
  clarity: number;
  vibrance: number;
  saturation: number;
  /* colour mixer, one value per band */
  hue: number[];
  sat: number[];
  lum: number[];
  /* black and white */
  mono: boolean;
  /** camera calibration, as in Lightroom: the red, green and blue primaries' hue and saturation, and the shadows' tint (−100..100) */
  calib: Calib;
  grayMix: number[];
  /* curves */
  parametric: { shadows: number; darks: number; lights: number; highlights: number; splits: [number, number, number] };
  curve: Point[];
  curveR: Point[];
  curveG: Point[];
  curveB: Point[];
  /* colour grading (also what old split-toning maps onto) */
  grade: { shadows: Tint; midtones: Tint; highlights: Tint; global: Tint; blending: number; balance: number };
  /* effects */
  grain: { amount: number; size: number; roughness: number };
  vignette: { amount: number; midpoint: number; feather: number };
  /** motion blur: pan (along a direction), zoom (out from a point) or spin (around it), limited to a mask if one is named */
  motion: Motion;
  /* detail */
  sharpness: number; // 0..150
  /** RAW noise reduction, 0..100: luminance (grain) and colour (blotches) */
  noise: number;
  colorNoise: number;
  /* geometry */
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  straighten: number; // -45..45 degrees
  aspect: Aspect;
  crop: Crop;
}

export type ParamKey = keyof EditParams;

const LINE: Point[] = [
  [0, 0],
  [255, 255],
];
const zero8 = () => [0, 0, 0, 0, 0, 0, 0, 0];
const tint = (): Tint => ({ h: 0, s: 0, l: 0 });

/** No adjustment at all: the photo as it came in. */
export function neutral(): EditParams {
  return {
    temp: 0,
    tint: 0,
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    clarity: 0,
    vibrance: 0,
    saturation: 0,
    hue: zero8(),
    sat: zero8(),
    lum: zero8(),
    mono: false,
    calib: { ...NO_CALIB },
    grayMix: zero8(),
    parametric: { shadows: 0, darks: 0, lights: 0, highlights: 0, splits: [25, 50, 75] },
    curve: LINE.map((p) => [...p] as Point),
    curveR: LINE.map((p) => [...p] as Point),
    curveG: LINE.map((p) => [...p] as Point),
    curveB: LINE.map((p) => [...p] as Point),
    grade: { shadows: tint(), midtones: tint(), highlights: tint(), global: tint(), blending: 50, balance: 0 },
    grain: { amount: 0, size: 25, roughness: 50 },
    vignette: { amount: 0, midpoint: 50, feather: 50 },
    motion: { ...NO_MOTION },
    sharpness: 0,
    noise: 0,
    colorNoise: 0,
    rotate: 0,
    flipH: false,
    straighten: 0,
    aspect: "original",
    crop: { x: 0, y: 0, w: 1, h: 1 },
  };
}

/* ---------- groups: what a preset can carry ---------- */

export interface Calib {
  shadowTint: number;
  redHue: number;
  redSat: number;
  greenHue: number;
  greenSat: number;
  blueHue: number;
  blueSat: number;
}
export const NO_CALIB: Calib = { shadowTint: 0, redHue: 0, redSat: 0, greenHue: 0, greenSat: 0, blueHue: 0, blueSat: 0 };
export function normalizeCalib(v: unknown): Calib {
  const o = (v ?? {}) as Partial<Calib>;
  const c = { ...NO_CALIB };
  for (const k of Object.keys(c) as (keyof Calib)[]) c[k] = clamp(o[k], -100, 100, 0);
  return c;
}

export type MotionKind = "pan" | "zoom" | "spin";
export interface Motion {
  kind: MotionKind;
  /** 0..100 */
  amount: number;
  /** pan: the direction things move, in degrees (0 = to the right, 90 = up), −180..180 */
  angle: number;
  /** pan only: 0 = even both ways; above, a one-sided trail that fades */
  trail: number;
  /** zoom and spin centre, in the frame (after turning and straightening, before the crop), 0..1 */
  x: number;
  y: number;
  /** a mask's id to limit the blur to ("" = the whole photo) */
  mask: string;
  /** blur outside the mask instead (keep the masked subject sharp) */
  outside: boolean;
}
export const NO_MOTION: Motion = { kind: "pan", amount: 0, angle: 0, trail: 0, x: 0.5, y: 0.5, mask: "", outside: true };

export type Group = "wb" | "tone" | "presence" | "color" | "curves" | "grading" | "effects" | "motion" | "detail" | "geometry";
export const GROUPS: Record<Group, ParamKey[]> = {
  wb: ["temp", "tint"],
  tone: ["exposure", "contrast", "highlights", "shadows", "whites", "blacks"],
  presence: ["clarity", "vibrance", "saturation"],
  color: ["hue", "sat", "lum", "mono", "grayMix", "calib"],
  curves: ["parametric", "curve", "curveR", "curveG", "curveB"],
  grading: ["grade"],
  effects: ["grain", "vignette"],
  motion: ["motion"],
  detail: ["sharpness", "noise", "colorNoise"],
  geometry: ["rotate", "flipH", "straighten", "aspect", "crop"],
};
export const GROUP_ORDER: Group[] = ["tone", "wb", "presence", "color", "curves", "grading", "effects", "detail", "motion", "geometry"];
/** Groups a new preset includes unless asked otherwise (geometry is per photo). */
export const DEFAULT_PRESET_GROUPS: Group[] = ["tone", "wb", "presence", "color", "curves", "grading", "effects", "detail"];
export const groupOf = (k: ParamKey): Group => GROUP_ORDER.find((g) => GROUPS[g].includes(k))!;

/* ---------- validation ---------- */

const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = typeof v === "string" ? parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const arr8 = (v: unknown, lo = -100, hi = 100) =>
  Array.from({ length: 8 }, (_, i) => clamp(Array.isArray(v) ? v[i] : 0, lo, hi, 0));
const ASPECTS: Aspect[] = ["free", "original", "1:1", "4:5", "5:4", "3:2", "2:3", "16:9", "9:16"];

/** A clean curve: sorted points inside 0..255, distinct x, both ends present. */
export function cleanCurve(v: unknown): Point[] {
  if (!Array.isArray(v)) return LINE.map((p) => [...p] as Point);
  const pts = v
    .filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && Number.isFinite(+p[0]) && Number.isFinite(+p[1]))
    .map(([x, y]) => [Math.min(255, Math.max(0, +x)), Math.min(255, Math.max(0, +y))] as Point)
    .sort((a, b) => a[0] - b[0])
    .filter((p, i, a) => i === 0 || p[0] > a[i - 1][0]);
  if (pts.length < 2) return LINE.map((p) => [...p] as Point);
  return pts;
}
export const isLine = (c: Point[]) => c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 255 && c[1][1] === 255;

function cleanTint(v: unknown): Tint {
  const o = (v ?? {}) as Partial<Tint>;
  return { h: ((clamp(o.h, -1e6, 1e6, 0) % 360) + 360) % 360, s: clamp(o.s, 0, 100, 0), l: clamp(o.l, -100, 100, 0) };
}

/** Any edit-shaped value, complete and inside its ranges. Unknown keys are dropped. */
export function normalizeMotion(v: unknown): Motion {
  const o = (v ?? {}) as Partial<Motion>;
  return {
    kind: o.kind === "zoom" || o.kind === "spin" ? o.kind : "pan",
    amount: clamp(o.amount, 0, 100, 0),
    angle: clamp(o.angle, -180, 180, 0),
    trail: clamp(o.trail, 0, 100, 0),
    x: clamp(o.x, -0.5, 1.5, 0.5),
    y: clamp(o.y, -0.5, 1.5, 0.5),
    mask: typeof o.mask === "string" ? o.mask.slice(0, 40) : "",
    outside: o.outside !== false,
  };
}

export function normalize(input: unknown): EditParams {
  const i = (input ?? {}) as Partial<Record<ParamKey, unknown>> & Record<string, unknown>;
  const d = neutral();
  const par = (i.parametric ?? {}) as Partial<EditParams["parametric"]>;
  const g = (i.grade ?? {}) as Partial<EditParams["grade"]>;
  const gr = (i.grain ?? {}) as Partial<EditParams["grain"]>;
  const vg = (i.vignette ?? {}) as Partial<EditParams["vignette"]>;
  const c = (i.crop ?? {}) as Partial<Crop>;
  const splits = Array.isArray(par.splits) ? par.splits : d.parametric.splits;
  const s1 = clamp(splits[0], 10, 70, 25), s2 = clamp(splits[1], s1 + 5, 85, 50), s3 = clamp(splits[2], s2 + 5, 90, 75);
  const cx = clamp(c.x, 0, 0.95, 0), cy = clamp(c.y, 0, 0.95, 0);
  const rot = clamp(i.rotate, 0, 270, 0);
  return {
    temp: clamp(i.temp, -100, 100, 0),
    tint: clamp(i.tint, -100, 100, 0),
    exposure: clamp(i.exposure, -5, 5, 0),
    contrast: clamp(i.contrast, -100, 100, 0),
    highlights: clamp(i.highlights, -100, 100, 0),
    shadows: clamp(i.shadows, -100, 100, 0),
    whites: clamp(i.whites, -100, 100, 0),
    blacks: clamp(i.blacks, -100, 100, 0),
    clarity: clamp(i.clarity, -100, 100, 0),
    vibrance: clamp(i.vibrance, -100, 100, 0),
    saturation: clamp(i.saturation, -100, 100, 0),
    hue: arr8(i.hue),
    sat: arr8(i.sat),
    lum: arr8(i.lum),
    mono: i.mono === true,
    calib: normalizeCalib(i.calib),
    grayMix: arr8(i.grayMix),
    parametric: {
      shadows: clamp(par.shadows, -100, 100, 0),
      darks: clamp(par.darks, -100, 100, 0),
      lights: clamp(par.lights, -100, 100, 0),
      highlights: clamp(par.highlights, -100, 100, 0),
      splits: [s1, s2, s3],
    },
    curve: cleanCurve(i.curve),
    curveR: cleanCurve(i.curveR),
    curveG: cleanCurve(i.curveG),
    curveB: cleanCurve(i.curveB),
    grade: {
      shadows: cleanTint(g.shadows),
      midtones: cleanTint(g.midtones),
      highlights: cleanTint(g.highlights),
      global: cleanTint(g.global),
      blending: clamp(g.blending, 0, 100, 50),
      balance: clamp(g.balance, -100, 100, 0),
    },
    grain: { amount: clamp(gr.amount, 0, 100, 0), size: clamp(gr.size, 0, 100, 25), roughness: clamp(gr.roughness, 0, 100, 50) },
    vignette: { amount: clamp(vg.amount, -100, 100, 0), midpoint: clamp(vg.midpoint, 0, 100, 50), feather: clamp(vg.feather, 0, 100, 50) },
    motion: normalizeMotion(i.motion),
    sharpness: clamp(i.sharpness, 0, 150, 0),
    noise: clamp(i.noise, 0, 100, 0),
    colorNoise: clamp(i.colorNoise, 0, 100, 0),
    rotate: ([0, 90, 180, 270] as const).find((r) => r === Math.round(rot / 90) * 90) ?? 0,
    flipH: i.flipH === true,
    straighten: clamp(i.straighten, -45, 45, 0),
    aspect: ASPECTS.includes(i.aspect as Aspect) ? (i.aspect as Aspect) : "original",
    crop: { x: cx, y: cy, w: clamp(c.w, 0.05, 1 - cx, 1 - cx), h: clamp(c.h, 0.05, 1 - cy, 1 - cy) },
  };
}

/** Only the keys present, each cleaned (for presets, which carry part of an edit). */
export function normalizePartial(input: unknown): Partial<EditParams> {
  if (!input || typeof input !== "object") return {};
  const full = normalize(input);
  const out: Partial<EditParams> = {};
  for (const k of Object.keys(input) as ParamKey[]) if (k in full) (out as Record<string, unknown>)[k] = full[k];
  return out;
}

/* ---------- comparing and blending ---------- */

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const isNeutral = (k: ParamKey, v: unknown) => same(v, neutral()[k]);

/** The keys of p that differ from no adjustment. */
export function changedKeys(p: Partial<EditParams>): ParamKey[] {
  const n = neutral();
  return (Object.keys(p) as ParamKey[]).filter((k) => k in n && !same(p[k], n[k]));
}

/** y at x on a curve's straight-line segments (for blending curves toward the diagonal). */
function curveAt(c: Point[], x: number) {
  for (let i = 1; i < c.length; i++) {
    if (x <= c[i][0]) {
      const [x0, y0] = c[i - 1], [x1, y1] = c[i];
      return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return c[c.length - 1][1];
}

function lerpValue(from: unknown, to: unknown, t: number, key?: string): unknown {
  if (typeof to === "number" && typeof from === "number") return from + (to - from) * t;
  if (typeof to === "boolean") return t >= 0.5 ? to : from;
  if (key && key.startsWith("curve") && Array.isArray(to)) {
    // blend each point toward the original curve at the same x
    const f = from as Point[];
    return (to as Point[]).map(([x, y]) => [x, curveAt(f, x) + (y - curveAt(f, x)) * t] as Point);
  }
  if (Array.isArray(to) && Array.isArray(from)) return to.map((v, i) => lerpValue(from[i], v, t));
  if (to && typeof to === "object" && from && typeof from === "object") {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(to)) {
      // hues aren't blended: a hue at 30 % saturation is still that hue
      o[k] = k === "h" ? (to as Record<string, unknown>)[k] : lerpValue((from as Record<string, unknown>)[k], (to as Record<string, unknown>)[k], t, k);
    }
    return o;
  }
  return t >= 0.5 ? to : from;
}

/**
 * A preset at an intensity: each value it carries, part-way from no adjustment (0) to the preset (1).
 * Geometry isn't blendable (a half crop is meaningless), so it applies whole above zero.
 */
export function atIntensity(values: Partial<EditParams>, amount: number): Partial<EditParams> {
  const t = Math.min(1, Math.max(0, amount));
  const n = neutral();
  const out: Partial<EditParams> = {};
  for (const k of Object.keys(values) as ParamKey[]) {
    if (!(k in n)) continue;
    const v = groupOf(k) === "geometry" ? (t > 0 ? values[k] : n[k]) : lerpValue(n[k], values[k], t, k);
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/* ---------- an edit: the photo's own adjustments plus an applied look ---------- */

export interface Look {
  kind: "preset" | "recipe";
  id: string;
  name: string;
  /** 0..1 */
  amount: number;
  /** the look's values at full strength; keys the person changes by hand leave this set */
  values: Partial<EditParams>;
}

/** A saved .cube from My LUTs, laid over the colour (by reference: the LUT stays in My LUTs). */
export interface LutLayer {
  id: string;
  name: string;
  /** 0..1 */
  amount: number;
}

export interface Edit {
  v: number;
  params: EditParams;
  look: Look | null;
  lut: LutLayer | null;
  /** Local adjustments (per photo; presets don't carry them). */
  masks: Mask[];
  /** How a RAW photo is developed; absent for other photos. */
  raw?: RawDev;
  /** Spot removal (per photo; presets don't carry it). */
  spots?: Spot[];
}

export const emptyEdit = (raw?: RawDev): Edit => ({ v: EDIT_VERSION, params: neutral(), look: null, lut: null, masks: [], ...(raw ? { raw } : {}) });

/** What the renderer draws: the photo's adjustments with the look, at its intensity, on top. */
export function effective(e: Edit): EditParams {
  if (!e.look) return e.params;
  return { ...e.params, ...atIntensity(e.look.values, e.look.amount) };
}

/**
 * Change one adjustment by hand. If the applied look carried it, the current value is kept and
 * that key stops following the look's intensity slider (as in Lightroom: a preset sets values,
 * and you adjust from there).
 */
export function setParam<K extends ParamKey>(e: Edit, key: K, value: EditParams[K]): Edit {
  const params = { ...e.params, [key]: value };
  if (!e.look || !(key in e.look.values)) return { ...e, params };
  const values = { ...e.look.values };
  delete values[key];
  return { ...e, params, look: Object.keys(values).length ? { ...e.look, values } : null };
}

/** Apply a preset or recipe: its keys follow the intensity slider; everything else is kept. */
export function applyLook(e: Edit, look: Omit<Look, "amount">, amount = 1): Edit {
  // a previous look is baked in first, so switching looks doesn't lose hand edits
  const params = effective(e);
  return { ...e, v: EDIT_VERSION, params, look: { ...look, values: normalizePartial(look.values), amount } };
}

/** The look's values become plain adjustments. */
export const bakeLook = (e: Edit): Edit => ({ ...e, v: EDIT_VERSION, params: effective(e), look: null });

/** Upgrade a stored edit from any earlier version. */
export function migrate(raw: unknown): Edit {
  const o = (raw ?? {}) as Partial<Edit> & { params?: unknown };
  // v1 is the first version; later versions add their steps here
  const look = o.look && typeof o.look === "object" ? (o.look as Look) : null;
  const lut = o.lut && typeof o.lut === "object" && typeof (o.lut as LutLayer).id === "string" ? (o.lut as LutLayer) : null;
  return {
    masks: normalizeMasks(o.masks),
    ...(Array.isArray(o.spots) && o.spots.length ? { spots: normalizeSpots(o.spots) } : {}),
    ...(o.raw ? { raw: normalizeRaw(o.raw) } : {}),
    lut: lut ? { id: lut.id, name: String(lut.name ?? ""), amount: clamp(lut.amount, 0, 1, 1) } : null,
    v: EDIT_VERSION,
    params: normalize(o.params),
    look: look
      ? {
          kind: look.kind === "recipe" ? "recipe" : "preset",
          id: String(look.id ?? ""),
          name: String(look.name ?? ""),
          amount: clamp(look.amount, 0, 1, 1),
          values: normalizePartial(look.values),
        }
      : null,
  };
}

/** Keep only the chosen groups of an edit (for "save as preset"). */
export function pick(p: EditParams, groups: Group[]): Partial<EditParams> {
  const out: Partial<EditParams> = {};
  for (const g of groups) for (const k of GROUPS[g]) (out as Record<string, unknown>)[k] = p[k];
  return out;
}

/** Colour-only keys: what a 3D LUT can carry. */
export const COLOR_KEYS: ParamKey[] = [...GROUPS.wb, ...GROUPS.tone, "vibrance", "saturation", ...GROUPS.color, ...GROUPS.curves, ...GROUPS.grading];
/** Keys a 3D LUT can't carry (spatial or geometric). */
export const NON_LUT_KEYS: ParamKey[] = ["clarity", "grain", "vignette", "motion", "sharpness", "noise", "colorNoise", ...GROUPS.geometry];
