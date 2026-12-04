/**
 * Lightroom / Camera Raw presets in and out.
 *
 * Reading never pretends: every setting in the file is reported as mapped (same meaning and
 * scale), approximated (carried over, but RAWDaddy draws it differently), unsupported (left
 * out) or ignored (bookkeeping such as names and version numbers). The original file is kept
 * with the imported preset.
 *
 * Accepts Camera Raw preset .xmp (settings as attributes or elements, curves as rdf:Seq) and the
 * older Lightroom Classic .lrtemplate (Lua tables). Runs without a DOM.
 */
import { BANDS, NO_CALIB, neutral, normalizePartial, isLine, type Calib, type EditParams, type Point } from "./model";
import { k } from "../i18n";

export type Status = "mapped" | "approximated" | "unsupported" | "ignored";
export interface ReportLine {
  field: string;
  value: string;
  status: Status;
  /** short reason, English (translated by the page) */
  note?: string;
}
export interface ImportResult {
  name: string;
  group: string;
  values: Partial<EditParams>;
  report: ReportLine[];
  /** settings that change nothing were left out of the report's counts */
  format: "xmp" | "lrtemplate";
}

/* ---------- reading the raw settings ---------- */

type Raw = Map<string, string | Point[]>;

const decode = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&amp;/g, "&");

function readXmp(text: string): { raw: Raw; name: string; group: string; masks: boolean; look: string } {
  const raw: Raw = new Map();
  // nested structures we don't map are cut out first, so their inner fields aren't mistaken for settings
  const masks = /<crs:(MaskGroupBasedCorrections|GradientBasedCorrections|CircularGradientBasedCorrections|PaintBasedCorrections|RetouchAreas)\b/.test(text);
  const lookM = /<crs:Look\b[\s\S]*?<\/crs:Look>/.exec(text);
  const lookName = lookM ? (/crs:Name="([^"]*)"/.exec(lookM[0])?.[1] ?? /<rdf:li[^>]*>([^<]+)<\/rdf:li>/.exec(lookM[0])?.[1] ?? "Look") : "";
  let body = text
    .replace(/<crs:(MaskGroupBasedCorrections|GradientBasedCorrections|CircularGradientBasedCorrections|PaintBasedCorrections|RetouchAreas|Look)\b[\s\S]*?<\/crs:\1>/g, "")
    .replace(/<crs:Look\b[^>]*\/>/g, "");
  const alt = (tag: string) => {
    const m = new RegExp(`<crs:${tag}>\\s*<rdf:Alt>\\s*<rdf:li[^>]*>([^<]*)</rdf:li>`).exec(body);
    return m ? decode(m[1]) : "";
  };
  const name = alt("Name") || (/crs:Name="([^"]*)"/.exec(body)?.[1] ?? "");
  const group = alt("Group");
  body = body.replace(/<crs:(Name|ShortName|SortName|Group|Description)>[\s\S]*?<\/crs:\1>/g, "");
  for (const m of body.matchAll(/<crs:(\w+)>\s*<rdf:Seq>([\s\S]*?)<\/rdf:Seq>\s*<\/crs:\1>/g)) {
    const pts = [...m[2].matchAll(/<rdf:li>\s*([-\d.]+)\s*,\s*([-\d.]+)\s*<\/rdf:li>/g)].map((p) => [+p[1], +p[2]] as Point);
    raw.set(m[1], pts);
  }
  for (const m of body.matchAll(/\bcrs:(\w+)="([^"]*)"/g)) raw.set(m[1], decode(m[2]));
  for (const m of body.matchAll(/<crs:(\w+)>([^<]*)<\/crs:\1>/g)) raw.set(m[1], decode(m[2].trim()));
  return { raw, name: decode(name), group, masks, look: lookName };
}

function readLrtemplate(text: string): { raw: Raw; name: string; group: string; masks: boolean; look: string } {
  const raw: Raw = new Map();
  const name = /\btitle\s*=\s*ZSTR\s*"(?:\$\$\$\/[^=]*=)?([^"]*)"/.exec(text)?.[1] ?? /\binternalName\s*=\s*"([^"]*)"/.exec(text)?.[1] ?? "";
  const start = text.search(/\bsettings\s*=\s*\{/);
  const body = start >= 0 ? text.slice(start) : text;
  for (const m of body.matchAll(/\b(\w+)\s*=\s*\{([-\d\s.,]*)\}/g)) {
    const nums = m[2].split(",").map((s) => parseFloat(s)).filter((n) => Number.isFinite(n));
    const pts: Point[] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
    raw.set(m[1], pts);
  }
  for (const m of body.matchAll(/\b(\w+)\s*=\s*(-?[\d.]+|true|false|"(?:[^"\\]|\\.)*")\s*[,}\n]/g)) {
    if (raw.has(m[1])) continue;
    raw.set(m[1], m[2].startsWith('"') ? m[2].slice(1, -1) : m[2] === "true" ? "True" : m[2] === "false" ? "False" : m[2]);
  }
  for (const k of ["id", "internalName", "title", "type", "uuid", "version", "settings", "value"]) raw.delete(k);
  return { raw, name, group: "", masks: /\bMaskGroupBasedCorrections\s*=|\bGradientBasedCorrections\s*=/.test(text), look: "" };
}

/* ---------- mapping ---------- */

const IGNORED = new Set([
  "PresetType", "Cluster", "UUID", "SupportsAmount", "SupportsAmount2", "SupportsColor", "SupportsMonochrome", "SupportsHighDynamicRange",
  "SupportsNormalDynamicRange", "SupportsSceneReferred", "SupportsOutputReferred", "RequiresRGBTables", "CameraModelRestriction",
  "Copyright", "ContactInfo", "Version", "ProcessVersion", "HasSettings", "ToneCurveName", "ToneCurveName2012", "ToneCurveName2012Red",
  "ToneCurveName2012Green", "ToneCurveName2012Blue", "AlreadyApplied", "HasCrop", "WhiteBalance", "about", "OverrideLookVignette",
  "LookAmount", "PresetAmount", "CurveRefineSaturation", "Name", "ShortName", "SortName", "Group", "Description",
]);

const NUM: Record<string, [keyof EditParams, number?]> = {
  Exposure2012: ["exposure"],
  Contrast2012: ["contrast"],
  Highlights2012: ["highlights"],
  Shadows2012: ["shadows"],
  Whites2012: ["whites"],
  Blacks2012: ["blacks"],
  Clarity2012: ["clarity"],
  Vibrance: ["vibrance"],
  Saturation: ["saturation"],
  IncrementalTemperature: ["temp"],
  IncrementalTint: ["tint"],
  Sharpness: ["sharpness"],
  LuminanceSmoothing: ["noise"],
  ColorNoiseReduction: ["colorNoise"],
};
const APPROX_NUM = new Set(["Highlights2012", "Shadows2012", "Whites2012", "Blacks2012", "Clarity2012", "Sharpness", "LuminanceSmoothing", "ColorNoiseReduction"]);
const NOTE: Record<string, string> = {
  Highlights2012: k("Lightroom adjusts this locally; here it is a global tone change."),
  Shadows2012: k("Lightroom adjusts this locally; here it is a global tone change."),
  Whites2012: k("Lightroom adjusts this locally; here it is a global tone change."),
  Blacks2012: k("Lightroom adjusts this locally; here it is a global tone change."),
  Clarity2012: k("Similar midtone contrast, drawn differently."),
  Sharpness: k("Simpler sharpening; radius and detail aren't used."),
  LuminanceSmoothing: k("RAWDaddy's own noise reduction, on RAW photos; detail and contrast aren't used."),
  ColorNoiseReduction: k("RAWDaddy's own noise reduction, on RAW photos; detail and contrast aren't used."),
  Temperature: k("An absolute white balance for raw files, turned into a relative shift."),
  Tint: k("An absolute white balance for raw files, turned into a relative shift."),
  Parametric: k("Same regions, drawn with RAWDaddy's curve shapes."),
  SplitToning: k("Mapped onto colour grading."),
  ColorGrade: k("Same wheels; the blending is simpler."),
  Grain: k("Film grain drawn by RAWDaddy; size and roughness follow the file."),
  Vignette: k("Post-crop vignette; roundness and style aren't used."),
  Texture: k("Texture isn't available yet."),
  Dehaze: k("Dehaze isn't available yet."),
  NR: k("Noise reduction isn't available."),
  Calibration: k("Camera calibration is approximated by shifting the red, green and blue primaries."),
  Lens: k("Lens corrections need the lens profile."),
  Profile: k("Uses a camera or look profile that isn't in the file."),
  Masks: k("Masks and local adjustments aren't available yet."),
  Unknown: k("RAWDaddy doesn't know this setting."),
  Crop: k("Crop in presets isn't applied."),
  Old: k("An older Lightroom setting (process version 2010 or earlier)."),
};

const fmt = (v: string | Point[]) => (Array.isArray(v) ? v.map((p) => `${p[0]},${p[1]}`).join(" ") : v);

function mapRaw(raw: Raw, masks: boolean, look: string): { values: Partial<EditParams>; report: ReportLine[] } {
  const n = neutral();
  const v: Record<string, unknown> = {};
  const report: ReportLine[] = [];
  const done = new Set<string>();
  const say = (field: string, status: Status, note?: string) => {
    if (done.has(field)) return;
    done.add(field);
    report.push({ field, value: fmt(raw.get(field) ?? ""), status, note });
  };
  const num = (k: string) => {
    const x = raw.get(k);
    const f = typeof x === "string" ? parseFloat(x.replace("+", "")) : NaN;
    return Number.isFinite(f) ? f : null;
  };

  for (const [k, [key]] of Object.entries(NUM)) {
    const x = num(k);
    if (x === null) continue;
    v[key] = x;
    say(k, APPROX_NUM.has(k) ? "approximated" : "mapped", NOTE[k]);
  }
  // older exposure (process version 2010) is close enough in EV
  if (!raw.has("Exposure2012") && num("Exposure") !== null) {
    v.exposure = num("Exposure");
    say("Exposure", "approximated", NOTE.Old);
  }
  // absolute white balance (raw presets) as a relative shift around daylight
  const T = num("Temperature"), Ti = num("Tint");
  if (T !== null && !raw.has("IncrementalTemperature")) {
    const mired = (k: number) => 1e6 / k;
    v.temp = Math.max(-100, Math.min(100, (mired(5500) - mired(T)) * 0.35));
    say("Temperature", "approximated", NOTE.Temperature);
  }
  if (Ti !== null && !raw.has("IncrementalTint")) {
    v.tint = Math.max(-100, Math.min(100, (Ti - 10) * 0.66));
    say("Tint", "approximated", NOTE.Tint);
  }

  // colour mixer
  for (const [prefix, key] of [["HueAdjustment", "hue"], ["SaturationAdjustment", "sat"], ["LuminanceAdjustment", "lum"], ["GrayMixer", "grayMix"]] as const) {
    if (!BANDS.some((b) => raw.has(prefix + b))) continue;
    v[key] = BANDS.map((b) => num(prefix + b) ?? 0);
    for (const b of BANDS) if (raw.has(prefix + b)) say(prefix + b, "mapped");
  }
  const gray = raw.get("ConvertToGrayscale");
  if (typeof gray === "string") {
    v.mono = /^true$/i.test(gray);
    say("ConvertToGrayscale", "mapped");
  }

  // curves
  for (const [field, key] of [["ToneCurvePV2012", "curve"], ["ToneCurvePV2012Red", "curveR"], ["ToneCurvePV2012Green", "curveG"], ["ToneCurvePV2012Blue", "curveB"], ["ToneCurve", "curve"]] as const) {
    const c = raw.get(field);
    if (!Array.isArray(c) || (field === "ToneCurve" && raw.has("ToneCurvePV2012"))) continue;
    v[key] = c;
    say(field, field === "ToneCurve" ? "approximated" : "mapped", field === "ToneCurve" ? NOTE.Old : undefined);
  }
  const par = { ...n.parametric, splits: [...n.parametric.splits] as [number, number, number] };
  let anyPar = false;
  for (const [field, k] of [["ParametricShadows", "shadows"], ["ParametricDarks", "darks"], ["ParametricLights", "lights"], ["ParametricHighlights", "highlights"]] as const) {
    const x = num(field);
    if (x === null) continue;
    par[k] = x;
    anyPar = true;
    say(field, "approximated", NOTE.Parametric);
  }
  ["ParametricShadowSplit", "ParametricMidtoneSplit", "ParametricHighlightSplit"].forEach((field, i) => {
    const x = num(field);
    if (x === null) return;
    par.splits[i] = x;
    anyPar = true;
    say(field, "approximated", NOTE.Parametric);
  });
  if (anyPar) v.parametric = par;

  // colour grading, and split toning (its older form)
  const grade = JSON.parse(JSON.stringify(n.grade)) as EditParams["grade"];
  let anyGrade = false;
  const gset = (field: string, apply: (x: number) => void, note: string) => {
    const x = num(field);
    if (x === null) return;
    apply(x);
    anyGrade = true;
    say(field, "approximated", note);
  };
  gset("SplitToningShadowHue", (x) => (grade.shadows.h = x), NOTE.SplitToning);
  gset("SplitToningShadowSaturation", (x) => (grade.shadows.s = x), NOTE.SplitToning);
  gset("SplitToningHighlightHue", (x) => (grade.highlights.h = x), NOTE.SplitToning);
  gset("SplitToningHighlightSaturation", (x) => (grade.highlights.s = x), NOTE.SplitToning);
  gset("SplitToningBalance", (x) => (grade.balance = x), NOTE.SplitToning);
  gset("ColorGradeMidtoneHue", (x) => (grade.midtones.h = x), NOTE.ColorGrade);
  gset("ColorGradeMidtoneSat", (x) => (grade.midtones.s = x), NOTE.ColorGrade);
  gset("ColorGradeMidtoneLum", (x) => (grade.midtones.l = x), NOTE.ColorGrade);
  gset("ColorGradeShadowLum", (x) => (grade.shadows.l = x), NOTE.ColorGrade);
  gset("ColorGradeHighlightLum", (x) => (grade.highlights.l = x), NOTE.ColorGrade);
  gset("ColorGradeGlobalHue", (x) => (grade.global.h = x), NOTE.ColorGrade);
  gset("ColorGradeGlobalSat", (x) => (grade.global.s = x), NOTE.ColorGrade);
  gset("ColorGradeGlobalLum", (x) => (grade.global.l = x), NOTE.ColorGrade);
  gset("ColorGradeBlending", (x) => (grade.blending = x), NOTE.ColorGrade);
  if (anyGrade) v.grade = grade;

  // camera calibration
  const CAL: [string, keyof Calib][] = [["ShadowTint", "shadowTint"], ["RedHue", "redHue"], ["RedSaturation", "redSat"], ["GreenHue", "greenHue"], ["GreenSaturation", "greenSat"], ["BlueHue", "blueHue"], ["BlueSaturation", "blueSat"]];
  if (CAL.some(([k]) => raw.has(k))) {
    const cal = { ...NO_CALIB };
    for (const [k, key] of CAL) {
      const x = num(k);
      if (x === null) continue;
      cal[key] = x;
      say(k, "approximated", NOTE.Calibration);
    }
    v.calib = cal;
  }

  // effects
  if (["GrainAmount", "GrainSize", "GrainFrequency"].some((k) => raw.has(k))) {
    v.grain = { amount: num("GrainAmount") ?? 0, size: num("GrainSize") ?? 25, roughness: num("GrainFrequency") ?? 50 };
    ["GrainAmount", "GrainSize", "GrainFrequency"].forEach((k) => raw.has(k) && say(k, "approximated", NOTE.Grain));
  }
  if (["PostCropVignetteAmount", "PostCropVignetteMidpoint", "PostCropVignetteFeather"].some((k) => raw.has(k))) {
    v.vignette = { amount: num("PostCropVignetteAmount") ?? 0, midpoint: num("PostCropVignetteMidpoint") ?? 50, feather: num("PostCropVignetteFeather") ?? 50 };
    ["PostCropVignetteAmount", "PostCropVignetteMidpoint", "PostCropVignetteFeather", "PostCropVignetteStyle"].forEach((k) => raw.has(k) && say(k, "approximated", NOTE.Vignette));
  }

  // everything else: say why it was left out
  for (const k of raw.keys()) {
    if (done.has(k)) continue;
    if (IGNORED.has(k) || /^Supports|^Requires|^Lens(Profile)?Enable$|Digest$|^Table_/.test(k)) say(k, "ignored");
    else if (/^Texture$/.test(k)) say(k, "unsupported", NOTE.Texture);
    else if (/^Dehaze$/.test(k)) say(k, "unsupported", NOTE.Dehaze);
    else if (/NoiseReduction|LuminanceSmoothing|LuminanceNoise|ColorNoise/.test(k)) say(k, "unsupported", NOTE.NR);
    else if (/^(Red|Green|Blue)(Hue|Saturation)$|^ShadowTint$/.test(k)) say(k, "unsupported", NOTE.Calibration);
    else if (/^Lens|^AutoLateralCA|^Defringe|^Perspective|^Upright|^Vignette(Amount|Midpoint)$|^ChromaticAberration/.test(k)) say(k, "unsupported", NOTE.Lens);
    else if (/^CameraProfile|^Look|RGBTable/.test(k)) say(k, "unsupported", NOTE.Profile);
    else if (/^Crop/.test(k)) say(k, "unsupported", NOTE.Crop);
    else if (/^PostCropVignette|^Grain|^Sharpen/.test(k)) say(k, "unsupported", NOTE.Vignette);
    else if (/^SplitToning|^ColorGrade/.test(k)) say(k, "unsupported", NOTE.ColorGrade);
    else if (/^(Brightness|FillLight|HighlightRecovery|Shadows|Contrast|Clarity)$/.test(k)) say(k, "unsupported", NOTE.Old);
    else say(k, "unsupported", NOTE.Unknown);
  }
  if (masks) report.push({ field: "Masks", value: "", status: "unsupported", note: NOTE.Masks });
  if (look) report.push({ field: "Look", value: look, status: "unsupported", note: NOTE.Profile });
  const cp = raw.get("CameraProfile");
  if (typeof cp === "string" && !done.has("CameraProfile")) say("CameraProfile", "unsupported", NOTE.Profile);

  return { values: normalizePartial(v), report };
}

/** Read a Lightroom preset file. Throws if it isn't one. */
export function readPreset(text: string, fileName = ""): ImportResult {
  const lr = /\.lrtemplate$/i.test(fileName) || (/\bs\s*=\s*\{/.test(text) && /\bsettings\s*=\s*\{/.test(text));
  if (!lr && !/camera-raw-settings|crs:/.test(text)) throw new Error("That file isn't a Lightroom preset.");
  const r = lr ? readLrtemplate(text) : readXmp(text);
  const { values, report } = mapRaw(r.raw, r.masks, r.look);
  const counted = report.filter((l) => l.status !== "ignored");
  if (!counted.length) throw new Error("That preset has no settings RAWDaddy can read.");
  return { name: r.name || fileName.replace(/\.[^.]+$/, "") || "Imported preset", group: r.group, values, report, format: lr ? "lrtemplate" : "xmp" };
}

/* ---------- writing ---------- */

const xmlEsc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const signed = (x: number, d = 0) => {
  const r = d ? +x.toFixed(d) : Math.round(x);
  return r > 0 ? `+${r}` : String(r);
};

export interface WriteOptions {
  name: string;
  group?: string;
  description?: string;
  /** true: white balance as a relative shift (JPEG, TIFF, HEIC); false: leave white balance to `extra` */
  rendered?: boolean;
  /** extra crs settings, written as given (they replace any of the same name) */
  extra?: [string, string][];
  /** crs settings to leave out */
  drop?: string[];
}

function uuid() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** The settings a preset writes, as crs name/value pairs plus curves. */
export function presetSettings(values: Partial<EditParams>, opts: Pick<WriteOptions, "rendered"> = {}) {
  const v = normalizePartial(values);
  const s: [string, string][] = [];
  const curves: [string, Point[]][] = [];
  const put = (k: string, x: string | number) => s.push([k, String(x)]);
  if (opts.rendered !== false) {
    if (v.temp !== undefined) put("IncrementalTemperature", signed(v.temp));
    if (v.tint !== undefined) put("IncrementalTint", signed(v.tint));
  }
  if (v.exposure !== undefined) put("Exposure2012", signed(v.exposure, 2));
  for (const [k, f] of [["contrast", "Contrast2012"], ["highlights", "Highlights2012"], ["shadows", "Shadows2012"], ["whites", "Whites2012"], ["blacks", "Blacks2012"], ["clarity", "Clarity2012"], ["vibrance", "Vibrance"], ["saturation", "Saturation"]] as const)
    if (v[k] !== undefined) put(f, signed(v[k]!));
  for (const [k, f] of [["hue", "HueAdjustment"], ["sat", "SaturationAdjustment"], ["lum", "LuminanceAdjustment"], ["grayMix", "GrayMixer"]] as const)
    if (v[k] !== undefined) BANDS.forEach((b, i) => put(f + b, signed(v[k]![i])));
  if (v.mono !== undefined) put("ConvertToGrayscale", v.mono ? "True" : "False");
  if (v.calib && Object.values(v.calib).some((x) => x)) {
    const c = v.calib;
    for (const [k, x] of [["ShadowTint", c.shadowTint], ["RedHue", c.redHue], ["RedSaturation", c.redSat], ["GreenHue", c.greenHue], ["GreenSaturation", c.greenSat], ["BlueHue", c.blueHue], ["BlueSaturation", c.blueSat]] as const) put(k, signed(x));
  }
  if (v.parametric) {
    const p = v.parametric;
    put("ParametricShadows", signed(p.shadows));
    put("ParametricDarks", signed(p.darks));
    put("ParametricLights", signed(p.lights));
    put("ParametricHighlights", signed(p.highlights));
    put("ParametricShadowSplit", Math.round(p.splits[0]));
    put("ParametricMidtoneSplit", Math.round(p.splits[1]));
    put("ParametricHighlightSplit", Math.round(p.splits[2]));
  }
  for (const [k, f] of [["curve", "ToneCurvePV2012"], ["curveR", "ToneCurvePV2012Red"], ["curveG", "ToneCurvePV2012Green"], ["curveB", "ToneCurvePV2012Blue"]] as const) {
    const c = v[k];
    if (!c) continue;
    curves.push([f, c.map(([x, y]) => [Math.round(x), Math.round(y)] as Point)]);
  }
  if (curves.length) {
    put("ToneCurveName2012", curves.every(([, c]) => isLine(c)) ? "Linear" : "Custom");
  }
  if (v.grade) {
    const g = v.grade;
    put("SplitToningShadowHue", Math.round(g.shadows.h));
    put("SplitToningShadowSaturation", Math.round(g.shadows.s));
    put("SplitToningHighlightHue", Math.round(g.highlights.h));
    put("SplitToningHighlightSaturation", Math.round(g.highlights.s));
    put("SplitToningBalance", signed(g.balance));
    put("ColorGradeMidtoneHue", Math.round(g.midtones.h));
    put("ColorGradeMidtoneSat", Math.round(g.midtones.s));
    put("ColorGradeShadowLum", signed(g.shadows.l));
    put("ColorGradeMidtoneLum", signed(g.midtones.l));
    put("ColorGradeHighlightLum", signed(g.highlights.l));
    put("ColorGradeGlobalHue", Math.round(g.global.h));
    put("ColorGradeGlobalSat", Math.round(g.global.s));
    put("ColorGradeGlobalLum", signed(g.global.l));
    put("ColorGradeBlending", Math.round(g.blending));
  }
  if (v.grain) {
    put("GrainAmount", Math.round(v.grain.amount));
    if (v.grain.amount) {
      put("GrainSize", Math.round(v.grain.size));
      put("GrainFrequency", Math.round(v.grain.roughness));
    }
  }
  if (v.vignette) {
    put("PostCropVignetteAmount", signed(v.vignette.amount));
    if (v.vignette.amount) {
      put("PostCropVignetteMidpoint", Math.round(v.vignette.midpoint));
      put("PostCropVignetteFeather", Math.round(v.vignette.feather));
      put("PostCropVignetteStyle", 1);
    }
  }
  if (v.sharpness !== undefined) put("Sharpness", Math.round(v.sharpness));
  if (v.noise !== undefined) put("LuminanceSmoothing", Math.round(v.noise));
  if (v.colorNoise !== undefined) put("ColorNoiseReduction", Math.round(v.colorNoise));
  return { settings: s, curves };
}

/** A Camera Raw / Lightroom preset (.xmp) with the given values. */
export function writePreset(values: Partial<EditParams>, opts: WriteOptions): string {
  const { settings, curves } = presetSettings(values, opts);
  const drop = new Set(opts.drop ?? []);
  const extra = new Map(opts.extra ?? []);
  const all = [...settings.filter(([k]) => !extra.has(k) && !drop.has(k)), ...extra];
  const L: string[] = [];
  const alt = (tag: string, text: string) =>
    L.push(`   <crs:${tag}>`, "    <rdf:Alt>", `     <rdf:li xml:lang="x-default">${xmlEsc(text)}</rdf:li>`, "    </rdf:Alt>", `   </crs:${tag}>`);
  L.push('<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 7.0-c000 1.000000, 0000/00/00-00:00:00        ">');
  L.push(' <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">');
  L.push('  <rdf:Description rdf:about=""');
  L.push('    xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"');
  const head: [string, string][] = [
    ["PresetType", "Normal"], ["Cluster", ""], ["UUID", uuid()], ["SupportsAmount", "False"], ["SupportsColor", "True"],
    ["SupportsMonochrome", "True"], ["SupportsHighDynamicRange", "True"], ["SupportsNormalDynamicRange", "True"],
    ["SupportsSceneReferred", "True"], ["SupportsOutputReferred", "True"], ["CameraModelRestriction", ""], ["Copyright", ""],
    ["ContactInfo", ""], ["Version", "15.0"], ["ProcessVersion", "11.0"],
  ];
  [...head, ...all, ["HasSettings", "True"]].forEach(([k, x]) => L.push(`   crs:${k}="${xmlEsc(x)}"`));
  L[L.length - 1] += ">";
  alt("Name", opts.name);
  alt("ShortName", "");
  alt("SortName", "");
  alt("Group", opts.group ?? "RAWDaddy");
  alt("Description", opts.description ?? "Made with RAWDaddy.");
  for (const [tag, pts] of curves) {
    if (drop.has(tag)) continue;
    L.push(`   <crs:${tag}>`, "    <rdf:Seq>");
    pts.forEach(([x, y]) => L.push(`     <rdf:li>${x}, ${y}</rdf:li>`));
    L.push("    </rdf:Seq>", `   </crs:${tag}>`);
  }
  L.push("  </rdf:Description>", " </rdf:RDF>", "</x:xmpmeta>", "");
  return L.join("\n");
}
