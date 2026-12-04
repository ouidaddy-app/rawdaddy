/**
 * Recipe → Lightroom preset (.xmp, three targets) and → .cube, each with a plain compatibility
 * report: what carries over closely, what is approximated, what is left out.
 * The XMP target logic follows Fuji Recipe Converter (MIT, sadziu).
 */
import { writeCube } from "../engine/lut";
import { bakeLut } from "../edit/color";
import { neutral, type EditParams } from "../edit/model";
import { writePreset } from "../edit/xmpPreset";
import { normalizeRecipe, recipeToLook, simById, wbById, type Recipe } from "./recipe";
import { k } from "../i18n";

export type Target = "fuji" | "raw" | "rendered";
export const TARGETS: Target[] = ["fuji", "raw", "rendered"];
export type Level = "close" | "approximate" | "omitted";
export interface CompatLine {
  /** English setting label (translated by the page) */
  setting: string;
  level: Level;
  /** English note (translated by the page) */
  note: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const signed = (n: number) => (Math.round(n) > 0 ? `+${Math.round(n)}` : String(Math.round(n)));

function tintFromShift(R: number, B: number): [number, number] {
  const x = R * Math.cos(0) + B * Math.cos((240 * Math.PI) / 180);
  const y = R * Math.sin(0) + B * Math.sin((240 * Math.PI) / 180);
  const mag = Math.hypot(x, y);
  return mag < 1e-6 ? [0, 0] : [Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360), Math.round(clamp(mag * 2.4, 0, 100))];
}

/** A Lightroom / Camera Raw preset for the recipe. */
export function recipeToXmp(input: Recipe, target: Target): { xmp: string; report: CompatLine[] } {
  const r = normalizeRecipe(input);
  const sim = simById(r.filmSim);
  const fuji = target === "fuji", rendered = target === "rendered";
  const look = recipeToLook(r, { simInProfile: fuji });
  const values: Partial<EditParams> = { ...look.values };
  const extra: [string, string][] = [];
  const drop: string[] = [];
  const report: CompatLine[] = [];
  const line = (setting: string, level: Level, note: string) => report.push({ setting, level, note });

  if (fuji) {
    extra.push(["CameraProfile", sim.profile]);
    if (sim.mono) drop.push("ConvertToGrayscale", ...["Red", "Orange", "Yellow", "Green", "Aqua", "Blue", "Purple", "Magenta"].map((b) => "GrayMixer" + b));
    line(k("Film Simulation"), "close", k("Uses Adobe's own camera-matching profile for this simulation. If Lightroom says it's missing, your camera doesn't offer it: use the “Raw from another camera” version."));
  } else {
    line(k("Film Simulation"), "approximate", k("Emulated with a tone curve, colour mixer and grading."));
  }

  // white balance
  const wb = wbById(r.whiteBalance);
  const base: [number, number] | undefined = r.whiteBalance === "kelvin" ? [r.kelvin, 10] : wb.lr;
  const shifted = r.wbShiftRed !== 0 || r.wbShiftBlue !== 0;
  if (rendered) {
    if (base) line(k("White Balance"), "omitted", k("A developed photo already has its white balance; only the shift is applied."));
    else line(k("White Balance"), "omitted", k("Auto white balance has no fixed value; the photo keeps its own."));
    line(k("WB shift"), "approximate", k("Applied as a relative temperature and tint change."));
  } else {
    delete values.temp;
    delete values.tint;
    if (base) {
      const miredShift = (r.wbShiftRed - r.wbShiftBlue) * 3, tintShift = (r.wbShiftRed + r.wbShiftBlue) * 2;
      extra.push(["WhiteBalance", "Custom"]);
      extra.push(["Temperature", String(Math.round(clamp(1e6 / (1e6 / base[0] - miredShift), 2000, 50000) / 50) * 50)]);
      extra.push(["Tint", signed(clamp(base[1] + tintShift, -150, 150))]);
      line(k("White Balance"), "approximate", k("Set as a temperature and tint close to the camera's preset, with the shift included."));
    } else {
      line(k("White Balance"), "omitted", k("This white balance has no fixed value: the photo keeps its own."));
      if (shifted && !sim.mono) {
        const [h, s] = tintFromShift(r.wbShiftRed, r.wbShiftBlue);
        values.grade = { ...(values.grade ?? neutral().grade), global: { h, s, l: 0 } };
        line(k("WB shift"), "approximate", k("Applied as a global colour grade."));
      }
    }
  }

  if (r.dRangePriority !== "off") line(k("D Range Priority"), "approximate", k("Softer highlights and shadows through the tone curve."));
  else {
    line(k("Dynamic Range"), "approximate", k("Highlights are pulled down, as the camera protects them."));
    line(k("Highlight / Shadow"), "approximate", k("Drawn with a tone curve."));
  }
  if (!sim.mono) line(k("Color"), "approximate", k("Global saturation."));
  if (r.colorChromeEffect !== "off" || r.colorChromeFxBlue !== "off") line(k("Color Chrome"), "approximate", k("Deeper saturated colours, through luminance."));

  // detail: raw files get Lightroom's own sharpening and noise reduction scales
  if (!rendered) {
    extra.push(["Sharpness", String(look.raw.sharpness)]);
    extra.push(["LuminanceSmoothing", String(look.raw.luminanceSmoothing)]);
    line(k("Sharpness / High ISO NR"), "approximate", k("Mapped to Lightroom's sharpening and noise reduction."));
  } else {
    line(k("High ISO NR"), "omitted", k("No noise reduction on a developed photo."));
  }
  if (r.grainEffect !== "off") line(k("Grain Effect"), "approximate", k("Lightroom grain at a similar amount and size."));
  if (r.clarity) line(k("Clarity"), "approximate", k("Lightroom clarity at a similar strength."));
  if (r.iso || r.exposureComp) line(k("ISO / exposure"), "omitted", k("Shooting settings, not part of the look."));

  const desc = [r.notes, r.author ? `Recipe by ${r.author}.` : "", "Made with RAWDaddy. An approximation of the in-camera look."].filter(Boolean).join(" ");
  const xmp = writePreset(values, { name: r.name, group: "Fuji Recipes", description: desc, rendered, extra, drop });
  return { xmp, report };
}

/** The recipe's colour as a .cube. Grain, clarity, sharpness and noise reduction can't be in a LUT. */
export function recipeToCube(input: Recipe, n = 33): { cube: string; lut: Float32Array; report: CompatLine[] } {
  const r = normalizeRecipe(input);
  const look = recipeToLook(r);
  const p = { ...neutral(), ...look.values, grain: neutral().grain, clarity: 0, sharpness: 0 };
  const lut = bakeLut(p, n);
  const report: CompatLine[] = [
    { setting: k("Film Simulation"), level: "approximate", note: k("Emulated colour and tone.") },
    { setting: k("White Balance"), level: "omitted", note: k("A LUT can't know the scene's light; only the WB shift is included.") },
  ];
  for (const [on, setting] of [[r.grainEffect !== "off", k("Grain Effect")], [r.clarity !== 0, k("Clarity")], [r.sharpness !== 0, k("Sharpness")], [r.noiseReduction !== 0, k("High ISO NR")]] as const)
    if (on) report.push({ setting, level: "omitted", note: k("A 3D LUT holds colour only.") });
  return { cube: writeCube(Float64Array.from(lut), n, r.name), lut, report };
}

/** The recipe as plain text (Fuji Studio reads this back). */
export function recipeToText(input: Recipe, fields: { label: string; value: string }[]): string {
  const r = normalizeRecipe(input);
  return [r.name + (r.author ? ` — by ${r.author}` : ""), ...fields.map((f) => `${f.label}: ${f.value}`), ...(r.notes ? ["", r.notes] : [])].join("\n");
}
