/**
 * Fujifilm recipes: the schema (X-T5 first), validation and the translation into RAWDaddy's edit
 * model, so a recipe previews, exports to Lightroom and bakes into a .cube through the same
 * renderer as everything else.
 *
 * Film simulation looks are hand-tuned approximations described as differences from PROVIA, not
 * measurements of Fujifilm's processing; the app says so wherever one is shown.
 *
 * Schema, film simulation approximations, white-balance equivalents and the recipe → look mapping
 * are adapted from Fuji Recipe Converter by sadziu and contributors (MIT licence,
 * https://github.com/sadziu/Fuji-Recipe-Converter). See THIRD-PARTY-NOTICES.md.
 */
import { BANDS, neutral, type EditParams, type Point } from "../edit/model";
import { k } from "../i18n";

type Bands = Partial<Record<(typeof BANDS)[number], number>>;
interface SimDef {
  id: string;
  name: string;
  /** Adobe Camera Matching profile name (for Fujifilm raw files) */
  profile: string;
  /** value in X RAW Studio .FP1/.FP2/.FP3 files */
  fp: string;
  aliases: string[];
  sat?: number;
  shadow?: number;
  high?: number;
  lift?: number;
  hue?: Bands;
  satB?: Bands;
  lum?: Bands;
  grade?: [number, number, number, number];
  mono?: boolean;
  mix?: Bands;
  tone?: [number, number];
}
export interface FilmSim extends Required<Omit<SimDef, "hue" | "satB" | "lum" | "mix" | "grade" | "tone">> {
  hue: number[];
  satB: number[];
  lum: number[];
  mix: number[];
  grade?: [number, number, number, number];
  tone?: [number, number];
}

const DEFS: SimDef[] = [
  { id: "provia", name: "PROVIA / Standard", profile: "Camera PROVIA/Standard", fp: "Provia", aliases: ["provia/standard", "provia standard", "provia", "standard"] },
  { id: "velvia", name: "Velvia / Vivid", profile: "Camera Velvia/Vivid", fp: "Velvia", aliases: ["velvia/vivid", "velvia vivid", "velvia", "vivid"],
    sat: 26, shadow: 0.03, high: 0.025, satB: { Green: 10, Blue: 10, Red: 5 }, lum: { Blue: -10, Aqua: -5 }, hue: { Red: -4 } },
  { id: "astia", name: "ASTIA / Soft", profile: "Camera ASTIA/Soft", fp: "Astia", aliases: ["astia/soft", "astia soft", "astia", "soft"],
    sat: 8, shadow: -0.012, high: 0.01, satB: { Orange: -6 }, lum: { Orange: 4 } },
  { id: "classic-chrome", name: "Classic Chrome", profile: "Camera CLASSIC CHROME", fp: "Classic", aliases: ["classic chrome", "classicchrome", "chrome"],
    sat: -16, shadow: 0.035, high: 0.008, hue: { Red: 6, Green: 8, Blue: -12, Aqua: -6 },
    satB: { Red: -8, Yellow: -8, Green: -22, Aqua: -18, Blue: -22, Magenta: -15 }, lum: { Blue: -12, Aqua: -8, Red: -4 } },
  { id: "reala-ace", name: "REALA ACE", profile: "Camera REALA ACE", fp: "RealaAce", aliases: ["reala ace", "realaace", "reala"],
    sat: -4, shadow: 0.018, high: 0.004, satB: { Green: -6, Blue: -6 }, hue: { Blue: -4 } },
  { id: "pro-neg-hi", name: "PRO Neg. Hi", profile: "Camera PRO Neg Hi", fp: "NEGAhi", aliases: ["pro neg. hi", "pro neg hi", "pro neg high", "proneghi", "neg hi", "negahi"],
    sat: -10, shadow: 0.022, high: 0.015, satB: { Orange: -5 } },
  { id: "pro-neg-std", name: "PRO Neg. Std", profile: "Camera PRO Neg Std", fp: "NEGAStd", aliases: ["pro neg. std", "pro neg std", "pro neg standard", "pronegstd", "neg std", "negastd"],
    sat: -14, shadow: -0.02, high: -0.015, satB: { Orange: -5 } },
  { id: "classic-neg", name: "Classic Neg.", profile: "Camera CLASSIC Neg", fp: "ClassicNEGA", aliases: ["classic negative", "classic neg.", "classic neg", "classicneg", "classicnega"],
    sat: -10, shadow: 0.045, high: 0.02, hue: { Red: 4, Yellow: -8, Green: 18, Blue: -8 },
    satB: { Yellow: -15, Green: -25, Aqua: -10, Blue: -12, Red: 6 }, lum: { Red: -8, Green: -6, Blue: -6 }, grade: [185, 6, 45, 5] },
  { id: "nostalgic-neg", name: "Nostalgic Neg.", profile: "Camera NOSTALGIC Neg", fp: "NostalgicNEGA", aliases: ["nostalgic negative", "nostalgic neg.", "nostalgic neg", "nostalgicneg", "nostalgic"],
    sat: -4, shadow: 0.012, high: -0.012, hue: { Blue: -8, Green: 5 }, satB: { Orange: 10, Yellow: 8, Blue: -12, Aqua: -10 }, lum: { Blue: -5 }, grade: [30, 4, 42, 10] },
  { id: "eterna", name: "ETERNA / Cinema", profile: "Camera ETERNA/Cinema", fp: "Eterna", aliases: ["eterna/cinema", "eterna cinema", "eterna", "cinema"],
    sat: -24, shadow: -0.04, high: -0.035, lift: 0.012, satB: { Green: -6 } },
  { id: "bleach-bypass", name: "ETERNA Bleach Bypass", profile: "Camera ETERNA BLEACH BYPASS", fp: "BleachBypass", aliases: ["eterna bleach bypass", "bleach bypass", "bleachbypass"],
    sat: -45, shadow: 0.07, high: 0.04 },
  { id: "acros", name: "ACROS", profile: "Camera ACROS", fp: "Acros", aliases: ["acros"], mono: true, shadow: 0.03, high: 0.02 },
  { id: "acros-ye", name: "ACROS + Ye Filter", profile: "Camera ACROS+Ye FILTER", fp: "AcrosYe",
    aliases: ["acros + ye filter", "acros+ye filter", "acros + ye", "acros+ye", "acros +y", "acros ye", "acros+y", "acros yellow"],
    mono: true, shadow: 0.03, high: 0.02, mix: { Yellow: 20, Orange: 12, Blue: -25, Aqua: -10 } },
  { id: "acros-r", name: "ACROS + R Filter", profile: "Camera ACROS+R FILTER", fp: "AcrosR",
    aliases: ["acros + r filter", "acros+r filter", "acros + r", "acros+r", "acros +r", "acros r", "acros red"],
    mono: true, shadow: 0.03, high: 0.02, mix: { Red: 30, Orange: 20, Blue: -45, Aqua: -30, Green: -10 } },
  { id: "acros-g", name: "ACROS + G Filter", profile: "Camera ACROS+G FILTER", fp: "AcrosG",
    aliases: ["acros + g filter", "acros+g filter", "acros + g", "acros+g", "acros +g", "acros g", "acros green"],
    mono: true, shadow: 0.03, high: 0.02, mix: { Green: 30, Yellow: 10, Red: -20, Magenta: -15 } },
  { id: "monochrome", name: "Monochrome", profile: "Camera MONOCHROME", fp: "BW", aliases: ["monochrome", "black & white", "black and white", "b&w", "bw"], mono: true },
  { id: "monochrome-ye", name: "Monochrome + Ye Filter", profile: "Camera MONOCHROME+Ye FILTER", fp: "BYe",
    aliases: ["monochrome + ye filter", "monochrome+ye filter", "monochrome + ye", "monochrome+ye", "monochrome +y", "monochrome ye", "monochrome yellow", "bye"],
    mono: true, mix: { Yellow: 20, Orange: 12, Blue: -25, Aqua: -10 } },
  { id: "monochrome-r", name: "Monochrome + R Filter", profile: "Camera MONOCHROME+R FILTER", fp: "BR",
    aliases: ["monochrome + r filter", "monochrome+r filter", "monochrome + r", "monochrome+r", "monochrome +r", "monochrome r", "monochrome red"],
    mono: true, mix: { Red: 30, Orange: 20, Blue: -45, Aqua: -30, Green: -10 } },
  { id: "monochrome-g", name: "Monochrome + G Filter", profile: "Camera MONOCHROME+G FILTER", fp: "BG",
    aliases: ["monochrome + g filter", "monochrome+g filter", "monochrome + g", "monochrome+g", "monochrome +g", "monochrome g", "monochrome green"],
    mono: true, mix: { Green: 30, Yellow: 10, Red: -20, Magenta: -15 } },
  { id: "sepia", name: "Sepia", profile: "Camera SEPIA", fp: "Sepia", aliases: ["sepia"], mono: true, tone: [38, 22] },
];

const bands = (o?: Bands) => BANDS.map((b) => o?.[b] ?? 0);
export const SIMS: FilmSim[] = DEFS.map((s) => ({
  ...s,
  sat: s.sat ?? 0,
  shadow: s.shadow ?? 0,
  high: s.high ?? 0,
  lift: s.lift ?? 0,
  mono: !!s.mono,
  hue: bands(s.hue),
  satB: bands(s.satB),
  lum: bands(s.lum),
  mix: bands(s.mix),
}));
export const simById = (id: string) => SIMS.find((s) => s.id === id) ?? SIMS[0];

export interface WbPreset {
  id: string;
  name: string;
  /** Lightroom raw equivalent: [kelvin, tint] */
  lr?: [number, number];
  aliases: string[];
}
export const WB: WbPreset[] = [
  { id: "auto", name: k("Auto"), aliases: ["auto white balance", "auto wb", "awb", "auto"] },
  { id: "auto-white", name: k("Auto (White Priority)"), aliases: ["auto white priority", "white priority"] },
  { id: "auto-ambience", name: k("Auto (Ambience Priority)"), aliases: ["auto ambience priority", "ambience priority", "auto ambiance priority"] },
  { id: "daylight", name: k("Daylight"), lr: [5500, 10], aliases: ["daylight", "fine", "sunny"] },
  { id: "shade", name: k("Shade"), lr: [7500, 10], aliases: ["shade"] },
  { id: "fluorescent-1", name: k("Fluorescent 1 (Daylight)"), lr: [6500, 20], aliases: ["fluorescent light 1", "fluorescent 1", "fl light 1", "flight1", "fluorescent-1"] },
  { id: "fluorescent-2", name: k("Fluorescent 2 (Warm White)"), lr: [4800, 21], aliases: ["fluorescent light 2", "fluorescent 2", "fl light 2", "flight2", "fluorescent-2"] },
  { id: "fluorescent-3", name: k("Fluorescent 3 (Cool White)"), lr: [4200, 21], aliases: ["fluorescent light 3", "fluorescent 3", "fl light 3", "flight3", "fluorescent-3"] },
  { id: "incandescent", name: k("Incandescent"), lr: [2850, 0], aliases: ["incandescent", "incand", "tungsten"] },
  { id: "underwater", name: k("Underwater"), aliases: ["underwater", "uwater"] },
  { id: "kelvin", name: k("Colour temperature (K)"), aliases: ["colour temperature", "color temperature", "kelvin", "temperature"] },
  { id: "custom", name: k("Custom"), aliases: ["custom 1", "custom 2", "custom 3", "custom"] },
];
export const wbById = (id: string) => WB.find((w) => w.id === id) ?? WB[0];

/* ---------- the recipe ---------- */

export type OWS = "off" | "weak" | "strong";
export interface Recipe {
  name: string;
  author: string;
  notes: string;
  /** camera model the recipe is set up for (settings and ranges are checked against it) */
  camera: string;
  filmSim: string;
  dynamicRange: "auto" | "dr100" | "dr200" | "dr400";
  dRangePriority: "off" | "auto" | "weak" | "strong";
  whiteBalance: string;
  kelvin: number;
  wbShiftRed: number;
  wbShiftBlue: number;
  grainEffect: OWS;
  grainSize: "small" | "large";
  colorChromeEffect: OWS;
  colorChromeFxBlue: OWS;
  color: number;
  monoWC: number;
  monoMG: number;
  sharpness: number;
  highlight: number;
  shadow: number;
  noiseReduction: number;
  clarity: number;
  iso: string;
  exposureComp: string;
  /** where it came from, for attribution */
  sourceUrl: string;
}

export type FieldKey = Exclude<keyof Recipe, "name" | "author" | "notes" | "sourceUrl">;
export interface Field {
  key: FieldKey;
  label: string;
  group: "film" | "wb" | "color" | "texture" | "shooting";
  type: "select" | "number" | "text";
  options?: [string, string][];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** shown and used only when this holds */
  when?: (r: Recipe) => boolean;
}

/* ---------- cameras ---------- */

/**
 * What each sensor generation offers. Recipes sites group recipes the same way (X-Trans III, IV,
 * V). A few bodies differ from their generation and are listed as exceptions; current firmware is
 * assumed (REALA ACE reached the X-T5, X-H2, X-H2S and X-S20 in June 2024).
 */
export type Gen = "x5" | "x4" | "x4early" | "x3";
export interface Caps {
  gen: Gen;
  sims: string[];
  dRangePriority: boolean;
  colorChrome: boolean;
  fxBlue: boolean;
  grainSize: boolean;
  clarity: boolean;
  monoColor: boolean;
  /** highlight and shadow in half steps */
  halfTone: boolean;
}
export const CAMERA_GROUPS: { gen: Gen; label: string; models: string[] }[] = [
  { gen: "x5", label: "X-Trans V", models: ["X-T5", "X-H2", "X-H2S", "X-S20", "X100VI", "X-T50", "X-M5", "X-E5"] },
  { gen: "x4", label: "X-Trans IV", models: ["X-T4", "X-S10", "X100V", "X-Pro3", "X-E4", "X-T30 II"] },
  { gen: "x4early", label: "X-T3 / X-T30", models: ["X-T3", "X-T30"] },
  { gen: "x3", label: "X-Trans III", models: ["X-T2", "X-Pro2", "X-E3", "X100F", "X-H1", "X-T20"] },
];
export const CAMERAS = CAMERA_GROUPS.flatMap((g) => g.models);
const ALL_SIMS = SIMS.map((s) => s.id);
const without = (...ids: string[]) => ALL_SIMS.filter((s) => !ids.includes(s));

/** The settings a camera offers. Unknown models are treated as the newest generation. */
export function capsOf(camera: string): Caps {
  const model = camera.replace(/^fujifilm\s+/i, "").trim().toUpperCase();
  const gen = CAMERA_GROUPS.find((g) => g.models.some((m) => m.toUpperCase() === model))?.gen ?? "x5";
  if (gen === "x5") return { gen, sims: ALL_SIMS, dRangePriority: true, colorChrome: true, fxBlue: true, grainSize: true, clarity: true, monoColor: true, halfTone: true };
  if (gen === "x4") {
    const noBleach = model === "X100V" || model === "X-PRO3";
    return { gen, sims: without("nostalgic-neg", "reala-ace", ...(noBleach ? ["bleach-bypass"] : [])), dRangePriority: true, colorChrome: true, fxBlue: true, grainSize: true, clarity: true, monoColor: true, halfTone: true };
  }
  if (gen === "x4early") return { gen, sims: without("classic-neg", "bleach-bypass", "nostalgic-neg", "reala-ace"), dRangePriority: true, colorChrome: true, fxBlue: false, grainSize: false, clarity: false, monoColor: true, halfTone: false };
  return {
    gen,
    sims: without("classic-neg", "bleach-bypass", "nostalgic-neg", "reala-ace", ...(model === "X-H1" ? [] : ["eterna"])),
    dRangePriority: false,
    colorChrome: false,
    fxBlue: false,
    grainSize: false,
    clarity: false,
    monoColor: false,
    halfTone: false,
  };
}
const OWS_OPTS: [OWS, string][] = [["off", k("Off")], ["weak", k("Weak")], ["strong", k("Strong")]];
const isMono = (r: Recipe) => simById(r.filmSim).mono;
const toneFree = (r: Recipe) => r.dRangePriority === "off";
const has = (cap: keyof Omit<Caps, "gen" | "sims" | "halfTone">) => (r: Recipe) => capsOf(r.camera)[cap];

/** X-T5 settings, in the camera's menu order. */
export const FIELDS: Field[] = [
  { key: "filmSim", label: k("Film Simulation"), group: "film", type: "select", options: SIMS.map((s) => [s.id, s.name]) },
  { key: "dRangePriority", label: k("D Range Priority"), group: "film", type: "select", options: [["off", k("Off")], ["auto", k("Auto")], ["weak", k("Weak")], ["strong", k("Strong")]], when: has("dRangePriority") },
  { key: "dynamicRange", label: k("Dynamic Range"), group: "film", type: "select", options: [["auto", k("Auto")], ["dr100", "DR100"], ["dr200", "DR200"], ["dr400", "DR400"]], when: toneFree },
  { key: "highlight", label: k("Highlight"), group: "film", type: "number", min: -2, max: 4, step: 0.5, when: toneFree },
  { key: "shadow", label: k("Shadow"), group: "film", type: "number", min: -2, max: 4, step: 0.5, when: toneFree },
  { key: "color", label: k("Color"), group: "film", type: "number", min: -4, max: 4, step: 1, when: (r) => !isMono(r) },
  { key: "monoWC", label: k("Monochromatic Color (warm / cool)"), group: "film", type: "number", min: -18, max: 18, step: 1, when: (r) => isMono(r) && capsOf(r.camera).monoColor },
  { key: "monoMG", label: k("Monochromatic Color (magenta / green)"), group: "film", type: "number", min: -18, max: 18, step: 1, when: (r) => isMono(r) && capsOf(r.camera).monoColor },
  { key: "whiteBalance", label: k("White Balance"), group: "wb", type: "select", options: WB.map((w) => [w.id, w.name]) },
  { key: "kelvin", label: k("Colour temperature"), group: "wb", type: "number", min: 2500, max: 10000, step: 10, unit: "K", when: (r) => r.whiteBalance === "kelvin" },
  { key: "wbShiftRed", label: k("WB shift red"), group: "wb", type: "number", min: -9, max: 9, step: 1 },
  { key: "wbShiftBlue", label: k("WB shift blue"), group: "wb", type: "number", min: -9, max: 9, step: 1 },
  { key: "colorChromeEffect", label: k("Color Chrome Effect"), group: "color", type: "select", options: OWS_OPTS, when: has("colorChrome") },
  { key: "colorChromeFxBlue", label: k("Color Chrome FX Blue"), group: "color", type: "select", options: OWS_OPTS, when: has("fxBlue") },
  { key: "grainEffect", label: k("Grain Effect"), group: "texture", type: "select", options: OWS_OPTS },
  { key: "grainSize", label: k("Grain size"), group: "texture", type: "select", options: [["small", k("Small")], ["large", k("Large")]], when: (r) => r.grainEffect !== "off" && capsOf(r.camera).grainSize },
  { key: "sharpness", label: k("Sharpness"), group: "texture", type: "number", min: -4, max: 4, step: 1 },
  { key: "clarity", label: k("Clarity"), group: "texture", type: "number", min: -5, max: 5, step: 1, when: has("clarity") },
  { key: "noiseReduction", label: k("High ISO NR"), group: "texture", type: "number", min: -4, max: 4, step: 1 },
  { key: "iso", label: k("ISO"), group: "shooting", type: "text" },
  { key: "exposureComp", label: k("Exposure compensation"), group: "shooting", type: "text" },
  { key: "camera", label: k("Camera"), group: "shooting", type: "text" },
];
export const fieldByKey = (k: string) => FIELDS.find((f) => f.key === k);

export const DEFAULT_RECIPE: Recipe = {
  name: "Untitled recipe",
  author: "",
  notes: "",
  camera: "X-T5",
  filmSim: "provia",
  dynamicRange: "dr100",
  dRangePriority: "off",
  whiteBalance: "auto",
  kelvin: 5500,
  wbShiftRed: 0,
  wbShiftBlue: 0,
  grainEffect: "off",
  grainSize: "small",
  colorChromeEffect: "off",
  colorChromeFxBlue: "off",
  color: 0,
  monoWC: 0,
  monoMG: 0,
  sharpness: 0,
  highlight: 0,
  shadow: 0,
  noiseReduction: 0,
  clarity: 0,
  iso: "",
  exposureComp: "",
  sourceUrl: "",
};

/** Anything recipe-shaped, complete and inside the camera's ranges. */
export function normalizeRecipe(input: unknown): Recipe {
  const i = (input ?? {}) as Record<string, unknown>;
  const r = { ...DEFAULT_RECIPE } as Record<string, unknown>;
  for (const k of ["name", "author", "notes", "sourceUrl"] as const) {
    if (typeof i[k] === "string") r[k] = (i[k] as string).slice(0, k === "notes" ? 2000 : 200);
  }
  for (const f of FIELDS) {
    let v = i[f.key];
    if (f.type === "select") {
      if (f.options!.some((o) => o[0] === v)) r[f.key] = v;
    } else if (f.type === "number") {
      v = typeof v === "string" ? parseFloat(v.replace("−", "-")) : v;
      if (typeof v === "number" && Number.isFinite(v)) {
        r[f.key] = Math.min(f.max!, Math.max(f.min!, Math.round(v / f.step!) * f.step!)) || 0;
      }
    } else if (typeof v === "string") r[f.key] = v.slice(0, 120);
  }
  if (!r.camera) r.camera = "X-T5";
  r.camera = String(r.camera).replace(/^fujifilm\s+/i, "");
  // settings the camera doesn't have go back to neutral, so they don't colour the look or the exports
  const caps = capsOf(r.camera as string);
  if (!caps.halfTone) for (const key of ["highlight", "shadow"] as const) r[key] = Math.round(r[key] as number);
  if (!caps.dRangePriority) r.dRangePriority = "off";
  if (!caps.colorChrome) r.colorChromeEffect = "off";
  if (!caps.fxBlue) r.colorChromeFxBlue = "off";
  if (!caps.grainSize) r.grainSize = "small";
  if (!caps.clarity) r.clarity = 0;
  if (!caps.monoColor) r.monoWC = r.monoMG = 0;
  return r as unknown as Recipe;
}

/** Settings that apply to this recipe (others are hidden and not exported). */
export const activeFields = (r: Recipe) => FIELDS.filter((f) => !f.when || f.when(r));

/* ---------- recipe → RAWDaddy edit ---------- */

const STRENGTH: Record<OWS, number> = { off: 0, weak: 1, strong: 2 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Hue and strength from a two-axis tint (a WB shift, or monochrome warm/cool + magenta/green). */
function tintFromAxes(ax: number, ay: number, hueX: number, hueY: number, gain: number): [number, number] {
  const rx = (hueX * Math.PI) / 180, ry = (hueY * Math.PI) / 180;
  const x = ax * Math.cos(rx) + ay * Math.cos(ry), y = ax * Math.sin(rx) + ay * Math.sin(ry);
  const mag = Math.hypot(x, y);
  if (mag < 1e-6) return [0, 0];
  return [Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360), Math.round(clamp(mag * gain, 0, 100))];
}

export interface DerivedLook {
  /** the recipe as RAWDaddy adjustments (what previews, .cube and the emulating XMP use) */
  values: Partial<EditParams>;
  sim: FilmSim;
  /** Lightroom raw-file settings with no place in the edit model */
  raw: { sharpness: number; luminanceSmoothing: number; drHighlights: number };
}

/**
 * The recipe as a look. With simInProfile, the film simulation itself is left to an Adobe Camera
 * Matching profile (Fujifilm raw files), so only the recipe's adjustments on top of it are made.
 */
export function recipeToLook(input: Recipe, opts: { simInProfile?: boolean } = {}): DerivedLook {
  const r = normalizeRecipe(input);
  const sim = simById(r.filmSim);
  const useSim = !opts.simInProfile;
  const toneOn = r.dRangePriority === "off";
  // D Range Priority flattens highlights and shadows instead of the tone settings
  const drp = { off: 0, auto: 1, weak: 1, strong: 2 }[r.dRangePriority];

  const TONE = 0.022;
  const shadow = (useSim ? sim.shadow : 0) + (toneOn ? r.shadow : -drp) * TONE;
  const high = (useSim ? sim.high : 0) + (toneOn ? r.highlight : -drp) * TONE;
  const lift = useSim ? sim.lift : 0;
  const curve: Point[] = [
    [0, lift * 255],
    [64, clamp(0.25 - shadow, 0.06, 0.4) * 255 + lift * 153],
    [128, 128],
    [191, clamp(0.75 + high, 0.6, 0.93) * 255],
    [255, 255],
  ].map(([x, y]) => [Math.round(x), Math.round(Math.min(255, Math.max(0, y)) * 10) / 10] as Point);
  const flat = Math.abs(shadow) < 1e-9 && Math.abs(high) < 1e-9 && lift === 0;

  const dr = toneOn ? (r.dynamicRange === "dr400" ? 2 : r.dynamicRange === "dr200" ? 1 : 0) : 0;
  const cce = STRENGTH[r.colorChromeEffect], ccb = STRENGTH[r.colorChromeFxBlue];
  const CCE_LUM = [-6, -5, -4, -6, 0, 0, -4, -6], CCB_LUM = [0, 0, 0, 0, -5, -10, -5, 0];
  const n = neutral();
  const hue = n.hue.map((_, i) => (useSim ? sim.hue[i] : 0));
  const sat = n.sat.map((_, i) => (useSim ? sim.satB[i] : 0));
  const lum = n.lum.map((_, i) => clamp((useSim ? sim.lum[i] : 0) + cce * CCE_LUM[i] + ccb * CCB_LUM[i], -100, 100));
  const grayMix = n.grayMix.map((_, i) => (sim.mono ? clamp((useSim ? sim.mix[i] : 0) + cce * CCE_LUM[i] + ccb * CCB_LUM[i], -100, 100) : 0));

  const g = (useSim && sim.grade) || [0, 0, 0, 0];
  let global: [number, number] = [0, 0];
  if (sim.mono) {
    global = tintFromAxes(r.monoWC, r.monoMG, 40, 310, 2.2);
    if (useSim && sim.tone && !global[1]) global = sim.tone;
  }

  const gs = STRENGTH[r.grainEffect];
  const values: Partial<EditParams> = {
    // white balance shift as a relative change (the scene's light isn't known for a developed photo)
    temp: clamp(Math.round((r.wbShiftRed - r.wbShiftBlue) * 2.2), -100, 100),
    tint: clamp(Math.round((r.wbShiftRed + r.wbShiftBlue) * 2.2), -100, 100),
    highlights: -18 * dr,
    curve: flat ? n.curve : curve,
    saturation: sim.mono ? 0 : clamp((useSim ? sim.sat : 0) + r.color * 6, -100, 100),
    hue: sim.mono ? n.hue : hue,
    sat: sim.mono ? n.sat : sat,
    lum: sim.mono ? n.lum : lum,
    mono: sim.mono,
    grayMix,
    grade: {
      shadows: { h: g[0], s: g[1], l: 0 },
      midtones: { h: 0, s: 0, l: 0 },
      highlights: { h: g[2], s: g[3], l: 0 },
      global: { h: global[0], s: global[1], l: 0 },
      blending: 50,
      balance: 0,
    },
    clarity: r.clarity * 7,
    grain: { amount: [0, 18, 35][gs], size: r.grainSize === "large" ? 45 : 20, roughness: 50 },
    sharpness: Math.max(0, r.sharpness) * 12,
  };
  return {
    values,
    sim,
    raw: { sharpness: clamp(40 + r.sharpness * 8, 0, 150), luminanceSmoothing: (r.noiseReduction + 4) * 4, drHighlights: -20 * dr },
  };
}

/* ---------- display ---------- */

export function formatValue(f: Field, r: Recipe): string {
  const v = r[f.key];
  if (f.type === "select") return f.options!.find((o) => o[0] === v)?.[1] ?? String(v);
  if (f.type === "number") {
    if (f.unit) return `${v} ${f.unit}`;
    const n = v as number;
    return (n > 0 ? "+" : "") + (f.step! < 1 ? n.toFixed(1).replace(/\.0$/, "") : String(n));
  }
  return String(v);
}

/** Starter recipes written for RAWDaddy (not taken from any published collection). */
export const STARTERS: Recipe[] = [
  { name: "Harbour Chrome", notes: "Muted documentary colour, warm cast, visible grain.",
    filmSim: "classic-chrome", dynamicRange: "dr200", whiteBalance: "daylight", wbShiftRed: 3, wbShiftBlue: -4,
    grainEffect: "weak", grainSize: "small", colorChromeEffect: "strong", colorChromeFxBlue: "weak",
    color: 1, sharpness: -1, highlight: -1, shadow: 1, noiseReduction: -4, clarity: -1 },
  { name: "Quiet Cinema", notes: "Low contrast, gentle colour, for flat light.",
    filmSim: "eterna", dynamicRange: "dr400", whiteBalance: "auto", wbShiftRed: 1, wbShiftBlue: -2,
    grainEffect: "weak", grainSize: "large", colorChromeEffect: "weak", colorChromeFxBlue: "off",
    color: 2, sharpness: -2, highlight: -1, shadow: -1, noiseReduction: -4, clarity: 0 },
  { name: "Late Bus Negative", notes: "Punchy negative-film colour with cooler greens.",
    filmSim: "classic-neg", dynamicRange: "dr100", whiteBalance: "auto", wbShiftRed: 2, wbShiftBlue: -3,
    grainEffect: "weak", grainSize: "small", colorChromeEffect: "off", colorChromeFxBlue: "strong",
    color: 1, sharpness: 0, highlight: 1, shadow: 1.5, noiseReduction: -4, clarity: 1 },
  { name: "Gravel Mono", notes: "Contrasty black and white, red filter, coarse grain.",
    filmSim: "acros-r", dynamicRange: "dr100", whiteBalance: "auto",
    grainEffect: "strong", grainSize: "large", highlight: 2, shadow: 2.5, sharpness: 1, noiseReduction: -4, clarity: 2 },
].map((r) => normalizeRecipe({ ...r, author: "RAWDaddy" }));
