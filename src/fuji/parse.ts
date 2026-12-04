/**
 * Recipe importers. parseAny(text) accepts:
 *   - RAWDaddy recipe JSON, Open Fuji Recipe (OFR v1) JSON, Fuji Recipe Converter JSON or share code
 *   - X RAW Studio profiles (.FP1 / .FP2 / .FP3, which are XML)
 *   - free text: "Label: value" lines, or labels and values on separate lines as OCR of a
 *     screenshot produces them (two-column layouts included)
 * and returns the values it found, which ones, and where they came from.
 *
 * Adapted from Fuji Recipe Converter by sadziu and contributors (MIT licence).
 * No DOM needed: the FP parser reads the XML with regular expressions, so this runs in tests too.
 */
import { DEFAULT_RECIPE, SIMS, WB, normalizeRecipe, simById, type Recipe } from "./recipe";

export type Found = { values: Partial<Recipe>; found: string[]; source: "text" | "screenshot" | "fp" | "json" | "ofr" | "share" | "photo" };

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
type Hit = { value: string; index: number; len: number; end: number; kelvin?: number; grainSize?: string };

/** Earliest (then longest) alias in s. */
function matchEnum(s: string, list: [string, string][]): Hit | null {
  let best: Hit | null = null;
  for (const [alias, id] of list) {
    const re = new RegExp("(?<![a-z0-9])" + esc(alias).replace(/\s+/g, "\\s*") + "(?![a-z0-9])", "i");
    const m = re.exec(s);
    if (!m) continue;
    if (!best || m.index < best.index || (m.index === best.index && m[0].length > best.len)) {
      best = { value: id, index: m.index, len: m[0].length, end: m.index + m[0].length };
    }
  }
  return best;
}
const aliasList = (items: { id: string; name: string; aliases: string[] }[]): [string, string][] =>
  items.flatMap((it) => [[it.name, it.id] as [string, string], ...it.aliases.map((a) => [a, it.id] as [string, string])]);
const SIM_ALIASES = aliasList(SIMS);
const WB_ALIASES = aliasList(WB);
const GENERIC = new Set(["standard", "soft", "vivid", "chrome", "cinema", "bw", "b&w"]);
const SIM_STRICT = SIM_ALIASES.filter(([a]) => !GENERIC.has(a));
const OWS: [string, string][] = [["off", "off"], ["weak", "weak"], ["strong", "strong"], ["none", "off"]];
const SIZES: [string, string][] = [["small", "small"], ["large", "large"]];

/** A signed number; OCR often turns minus signs into dashes or tildes. */
function matchNumber(s: string): Hit | null {
  const m = /([+\-−–—~]?)\s?(\d+(?:[.,]\d+)?)/.exec(s);
  if (!m) return null;
  const v = parseFloat(m[2].replace(",", "."));
  return { value: String(m[1] && m[1] !== "+" ? -v : v), index: m.index, len: m[0].length, end: m.index + m[0].length };
}

const VALUE: Record<string, (s: string) => Hit | null> = {
  filmSim: (s) => matchEnum(s, SIM_ALIASES),
  dynamicRange: (s) => {
    const m = /DR\s*-?\s*(100|200|400)|\b(100|200|400)\s*%?|\b(auto)\b/i.exec(s);
    return m ? { value: m[3] ? "auto" : "dr" + (m[1] || m[2]), index: m.index, len: m[0].length, end: m.index + m[0].length } : null;
  },
  dRangePriority: (s) => matchEnum(s, [["off", "off"], ["auto", "auto"], ["weak", "weak"], ["strong", "strong"]]),
  whiteBalance: (s) => {
    let k = /(\d{4,5})\s*K\b/i.exec(s);
    const e = matchEnum(s, WB_ALIASES);
    if (k && (!e || k.index < e.index)) return { value: "kelvin", kelvin: +k[1], index: k.index, len: k[0].length, end: k.index + k[0].length };
    if (e && e.value === "kelvin") {
      k = /^\s*[:(,]?\s*(\d{4,5})\s*K?\b/i.exec(s.slice(e.end));
      if (k) {
        e.kelvin = +k[1];
        e.end += k[0].length;
      }
    }
    return e;
  },
  grainEffect: (s) => {
    const e = matchEnum(s, OWS);
    if (e) {
      const z = matchEnum(s.slice(e.end, e.end + 12), SIZES);
      if (z) {
        e.grainSize = z.value;
        e.end += z.end;
      }
    }
    return e;
  },
  grainSize: (s) => matchEnum(s, SIZES),
  colorChromeEffect: (s) => matchEnum(s, OWS),
  colorChromeFxBlue: (s) => matchEnum(s, OWS),
};
for (const k of ["kelvin", "wbShiftRed", "wbShiftBlue", "color", "monoWC", "monoMG", "sharpness", "highlight", "shadow", "noiseReduction", "clarity"])
  VALUE[k] = matchNumber;

// more specific labels first; matched spans are masked
const LABELS: [string, RegExp][] = [
  ["colorChromeFxBlue", /colou?r\s*chrome\s*(?:fx|effect)?\s*blue/gi],
  ["colorChromeEffect", /colou?r\s*chrome(?:\s*effect)?/gi],
  ["wbShiftRed", /(?:wb|white\s*balance)\s*shift\s*r(?:ed)?\b/gi],
  ["wbShiftBlue", /(?:wb|white\s*balance)\s*shift\s*b(?:lue)?\b/gi],
  ["whiteBalance", /white\s*balance|\bWB(?=\s*:)/gi],
  ["kelvin", /colou?r\s*temp(?:erature)?(?=\s*[:=]?\s*\d{4,5})/gi],
  ["_mask", /colou?r\s*temp(?:erature)?/gi],
  ["filmSim", /film\s*sim(?:ulation)?\b/gi],
  ["dRangePriority", /d[\s-]*range\s*priority/gi],
  ["dynamicRange", /dynamic\s*range|\bd[\s-]range\b/gi],
  ["grainSize", /grain\s*size/gi],
  ["grainEffect", /grain(?:\s*effect)?(?:\s*roughness)?/gi],
  ["monoWC", /mono(?:chromatic)?\s*colou?r\s*:?\s*\(?(?:warm\s*\/\s*cool|WC)\)?/gi],
  ["monoMG", /mono(?:chromatic)?\s*colou?r\s*:?\s*\(?(?:magenta\s*\/\s*green|MG)\)?/gi],
  ["highlight", /highlights?(?:\s*tone)?/gi],
  ["shadow", /shadows?(?:\s*tone)?/gi],
  ["sharpness", /sharp(?:ness|ening)/gi],
  ["noiseReduction", /(?:high\s*iso\s*)?noise\s*reduction|high\s*iso\s*nr|\bNR\b/gi],
  ["clarity", /clarit[yv]?/gi],
  ["exposureComp", /exposure(?:\s*compensation)?/gi],
  ["camera", /camera(?:\s*\/\s*sensor)?|\bsensor\b/gi],
  ["iso", /\biso\b/gi],
  ["color", /\bcolou?r\b/gi],
];
const TEXT_FIELDS = new Set(["iso", "exposureComp", "camera"]);

function findLabels(line: string) {
  const taken: [number, number][] = [];
  const found: { key: string; start: number; end: number }[] = [];
  for (const [key, re] of LABELS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      const a = m.index, b = a + m[0].length;
      if (b === a) {
        re.lastIndex++;
        continue;
      }
      if (taken.some((t) => a < t[1] && b > t[0])) continue;
      taken.push([a, b]);
      if (key !== "_mask") found.push({ key, start: a, end: b });
    }
  }
  // a label repeated inside its own value ("ISO: Auto, up to ISO 6400") belongs to that value
  return found.sort((x, y) => x.start - y.start).filter((lab, i, all) => i === 0 || all[i - 1].key !== lab.key);
}
const cleanText = (s: string) => s.replace(/^[\s:=|\-–—]+/, "").replace(/\s+/g, " ").trim();

/** Recipe values from typed, pasted or OCR'd text. */
export function parseText(text: string, opts: { ocr?: boolean } = {}): Found | null {
  const lines = String(text).replace(/ /g, " ").split(/\r?\n/);
  const values: Record<string, unknown> = {};
  const found: string[] = [];
  const labelled = lines.map(findLabels);
  const store = (key: string, res: Hit | { value: string }) => {
    if (key in values) return;
    values[key] = key in VALUE && VALUE[key] === matchNumber ? parseFloat(res.value) : res.value;
    found.push(key);
    const h = res as Hit;
    if (h.kelvin && !("kelvin" in values)) {
      values.kelvin = h.kelvin;
      found.push("kelvin");
    }
    if (h.grainSize && !("grainSize" in values)) {
      values.grainSize = h.grainSize;
      found.push("grainSize");
    }
  };

  lines.forEach((line, i) => {
    const labs = labelled[i];
    if (!labs.length) return;
    let inline = false;
    labs.forEach((lab, j) => {
      const seg = line.slice(lab.end, j + 1 < labs.length ? labs[j + 1].start : line.length);
      if (TEXT_FIELDS.has(lab.key)) {
        const t = cleanText(seg);
        if (t) {
          store(lab.key, { value: t });
          inline = true;
        }
        return;
      }
      const res = VALUE[lab.key](seg);
      if (!res) return;
      inline = true;
      store(lab.key, res);
      if (lab.key === "whiteBalance") {
        // "Daylight, +2 Red & -4 Blue": shifts written inside the white balance value
        const rs = /([+\-−–]?\s?\d)\s*R(?:ed)?\b/i.exec(seg), bs = /([+\-−–]?\s?\d)\s*B(?:lue)?\b/i.exec(seg);
        if (rs) store("wbShiftRed", matchNumber(rs[1])!);
        if (bs) store("wbShiftBlue", matchNumber(bs[1])!);
      }
    });
    if (inline) return;
    // labels only: the values sit on a following label-free line, in the same order
    for (let k = i + 1, tried = 0; k < lines.length && tried < 3; k++) {
      if (!lines[k].trim()) continue;
      if (labelled[k].length) break;
      tried++;
      let rest = lines[k];
      const hits: [string, Hit | { value: string }][] = [];
      labs.forEach((lab, j) => {
        if (TEXT_FIELDS.has(lab.key)) {
          if (j === labs.length - 1 && cleanText(rest)) hits.push([lab.key, { value: cleanText(rest) }]);
          return;
        }
        const res = VALUE[lab.key](rest);
        if (!res) return;
        hits.push([lab.key, res]);
        rest = rest.slice(res.end);
      });
      if (hits.length) {
        hits.forEach(([key, h]) => store(key, h));
        break;
      }
    }
  });

  // a film simulation named without its label (as a heading, say)
  if (!("filmSim" in values)) {
    const sim = matchEnum(String(text), SIM_STRICT);
    if (sim) {
      values.filmSim = sim.value;
      found.push("filmSim");
    }
  }
  if ("kelvin" in values && !("whiteBalance" in values)) values.whiteBalance = "kelvin";

  // the first line as the name ("Name, by Author"), for typed or pasted text
  if (!opts.ocr) {
    for (let n = 0; n < lines.length; n++) {
      const first = lines[n].trim();
      if (!first) continue;
      if (!labelled[n].length && first.length <= 80 && !matchEnum(first, SIM_STRICT)) {
        const by = /^(.*?)\s*(?:[—–-]\s*|,\s*)?\bby\s+(.+)$/i.exec(first);
        values.name = by && by[1] ? by[1] : first;
        if (by && by[1]) values.author = by[2];
      }
      break;
    }
  }
  return found.length ? { values: values as Partial<Recipe>, found, source: opts.ocr ? "screenshot" : "text" } : null;
}

/** X RAW Studio conversion profile (.FP1 / .FP2 / .FP3). */
export function parseFP(xml: string): Found | null {
  const s = String(xml).replace(/^﻿/, "");
  const group = /<PropertyGroup\b([^>]*)>([\s\S]*?)<\/PropertyGroup>/i.exec(s);
  if (!group) return null;
  const attr = (n: string) => new RegExp(`\\b${n}="([^"]*)"`, "i").exec(group[1])?.[1] ?? "";
  const tag = (n: string) => {
    const m = new RegExp(`<${n}>([^<]*)</${n}>`, "i").exec(group[2]);
    return m ? m[1].trim() : "";
  };
  const values: Record<string, unknown> = {};
  const found: string[] = [];
  const set = (k: string, v: unknown) => {
    if (v !== null && v !== undefined && v !== "") {
      values[k] = v;
      found.push(k);
    }
  };
  const num = (n: string, tenths = false) => {
    const t = tag(n), v = parseFloat(t);
    if (t === "" || !Number.isFinite(v)) return null;
    return tenths && Math.abs(v) > 4 ? v / 10 : v; // some firmware stores tones in tenths
  };
  const lower = (n: string) => tag(n).toLowerCase();
  const ows = (n: string) => {
    const t = lower(n);
    return t === "weak" || t === "strong" || t === "off" ? t : null;
  };

  const label = attr("label"), by = /^(.*)\s+by\s+(.+)$/i.exec(label);
  if (label) {
    values.name = by ? by[1] : label;
    if (by) values.author = by[2];
  }
  if (attr("device")) values.camera = attr("device");

  const fs = lower("FilmSimulation");
  if (fs) set("filmSim", SIMS.find((x) => x.fp.toLowerCase() === fs)?.id ?? matchEnum(fs, SIM_ALIASES)?.value);
  const dr = /(100|200|400)/.exec(tag("DynamicRange"));
  set("dynamicRange", dr ? "dr" + dr[1] : /auto/i.test(tag("DynamicRange")) ? "auto" : null);
  const drp = lower("DRangePriority");
  if (["auto", "weak", "strong"].includes(drp)) set("dRangePriority", drp);

  const wb = lower("WhiteBalance"), kelvin = parseInt(tag("WBColorTemp"), 10);
  if (wb === "temperature" || (!wb && kelvin > 0)) {
    set("whiteBalance", "kelvin");
    if (kelvin > 0) set("kelvin", kelvin);
  } else if (wb && wb !== "invalid") set("whiteBalance", matchEnum(wb, WB_ALIASES)?.value);

  set("wbShiftRed", num("WBShiftR"));
  set("wbShiftBlue", num("WBShiftB"));
  set("grainEffect", ows("GrainEffect"));
  const size = lower("GrainEffectSize");
  set("grainSize", size === "small" || size === "large" ? size : null);
  set("colorChromeEffect", ows("ChromeEffect"));
  set("colorChromeFxBlue", ows("ColorChromeBlue"));
  set("highlight", num("HighlightTone", true));
  set("shadow", num("ShadowTone", true));
  set("color", num("Color"));
  set("sharpness", num("Sharpness"));
  set("noiseReduction", num("NoisReduction"));
  set("clarity", num("Clarity"));
  set("monoWC", num("BlackImageTone"));
  set("monoMG", num("MonochromaticColor_RG"));
  const ev = /^([PM])(\d)P(\d\d)$/.exec(tag("ExposureBias"));
  if (ev) values.exposureComp = `${ev[1] === "M" ? "-" : "+"}${ev[2]}.${ev[3]} EV`;
  return found.length ? { values: values as Partial<Recipe>, found, source: "fp" } : null;
}

/* ---------- Open Fuji Recipe (OFR v1) ---------- */

const OFR_SIMS: Record<string, string> = {
  Provia: "provia", Velvia: "velvia", Astia: "astia", "Classic Chrome": "classic-chrome", "Pro Neg. Hi": "pro-neg-hi",
  "Pro Neg. Std": "pro-neg-std", "Classic Negative": "classic-neg", Eterna: "eterna", "Eterna Bleach Bypass": "bleach-bypass",
  "Nostalgic Negative": "nostalgic-neg", "Reala Ace": "reala-ace", "Acros STD": "acros", "Acros Yellow": "acros-ye",
  "Acros Red": "acros-r", "Acros Green": "acros-g", "Monochrome STD": "monochrome", "Monochrome Yellow": "monochrome-ye",
  "Monochrome Red": "monochrome-r", "Monochrome Green": "monochrome-g", Sepia: "sepia",
};
const OFR_WB: Record<string, string> = {
  Auto: "auto", "Auto (white priority)": "auto-white", "Auto (ambience priority)": "auto-ambience", Daylight: "daylight", Shade: "shade",
  Incandescent: "incandescent", "Fluorescent 1": "fluorescent-1", "Fluorescent 2": "fluorescent-2", "Fluorescent 3": "fluorescent-3",
  Kelvin: "kelvin", Underwater: "underwater", "Custom 1": "custom", "Custom 2": "custom", "Custom 3": "custom",
};
const inv = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function fromOfr(o: Record<string, unknown>): Found | null {
  if (o.v !== 1) return null;
  const v: Record<string, unknown> = {};
  const lc = (x: unknown) => (typeof x === "string" ? x.toLowerCase() : undefined);
  if (typeof o.name === "string") v.name = o.name;
  if (typeof o.source_attribution === "string") v.author = o.source_attribution;
  if (typeof o.source_url === "string") v.sourceUrl = o.source_url;
  if (Array.isArray(o.sensors) && o.sensors.length) v.notes = `Sensors: ${o.sensors.join(", ")}`;
  v.filmSim = OFR_SIMS[o.film_simulation as string];
  if (typeof o.dynamic_range === "string") v.dynamicRange = o.dynamic_range === "DR-Auto" ? "auto" : o.dynamic_range.toLowerCase();
  v.dRangePriority = lc(o.d_range_priority);
  v.grainEffect = lc(o.grain_roughness);
  v.grainSize = lc(o.grain_size);
  v.colorChromeEffect = lc(o.color_chrome_effect);
  v.colorChromeFxBlue = lc(o.color_chrome_fx_blue);
  v.whiteBalance = OFR_WB[o.white_balance as string];
  v.kelvin = o.wb_kelvin;
  v.wbShiftRed = o.white_balance_red;
  v.wbShiftBlue = o.white_balance_blue;
  v.highlight = o.highlight;
  v.shadow = o.shadow;
  v.color = o.color;
  v.sharpness = o.sharpness;
  v.noiseReduction = o.high_iso_nr;
  v.clarity = o.clarity;
  v.monoWC = o.monochromatic_color_warm_cool;
  v.monoMG = o.monochromatic_color_magenta_green;
  for (const k of Object.keys(v)) if (v[k] === undefined) delete v[k];
  return v.filmSim ? { values: v as Partial<Recipe>, found: Object.keys(v), source: "ofr" } : null;
}

export function toOfr(input: Recipe): Record<string, unknown> {
  const r = normalizeRecipe(input);
  const mono = simById(r.filmSim).mono;
  const o: Record<string, unknown> = { v: 1, name: r.name.replace(/[^\x20-\x7e]/g, "").slice(0, 25) };
  if (r.sourceUrl) o.source_url = r.sourceUrl;
  if (r.author) o.source_attribution = r.author;
  o.film_simulation = inv(OFR_SIMS)[r.filmSim];
  o.d_range_priority = cap(r.dRangePriority);
  if (r.dRangePriority === "off") {
    o.dynamic_range = r.dynamicRange === "auto" ? "DR-Auto" : r.dynamicRange.toUpperCase();
    o.highlight = r.highlight;
    o.shadow = r.shadow;
  }
  o.grain_roughness = cap(r.grainEffect);
  if (r.grainEffect !== "off") o.grain_size = cap(r.grainSize);
  if (!mono) {
    o.color_chrome_effect = cap(r.colorChromeEffect);
    o.color_chrome_fx_blue = cap(r.colorChromeFxBlue);
    o.color = r.color;
  } else {
    o.monochromatic_color_warm_cool = Math.max(-9, Math.min(9, r.monoWC));
    o.monochromatic_color_magenta_green = Math.max(-9, Math.min(9, r.monoMG));
  }
  o.white_balance = r.whiteBalance === "custom" ? "Custom 1" : inv(OFR_WB)[r.whiteBalance];
  if (r.whiteBalance === "kelvin") o.wb_kelvin = r.kelvin;
  o.white_balance_red = r.wbShiftRed;
  o.white_balance_blue = r.wbShiftBlue;
  o.sharpness = r.sharpness;
  o.high_iso_nr = r.noiseReduction;
  o.clarity = r.clarity;
  return o;
}

/* ---------- RAWDaddy recipe files and Fuji Recipe Converter share codes ---------- */

export const RECIPE_FORMAT = "rawdaddy-recipe";
export const recipeFile = (r: Recipe) => JSON.stringify({ format: RECIPE_FORMAT, v: 1, recipe: normalizeRecipe(r) }, null, 2);

function fromShareCode(text: string): Partial<Recipe> | null {
  const m = /FR1\.([A-Za-z0-9_-]+)/.exec(text || "");
  if (!m) return null;
  try {
    const bin = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
    const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    return o && typeof o === "object" && !Array.isArray(o) ? o : null;
  } catch {
    return null;
  }
}

/** Whatever was pasted or opened, as recipe values (or null if nothing was recognised). */
export function parseAny(text: string, opts: { ocr?: boolean } = {}): Found | null {
  const shared = fromShareCode(text);
  if (shared) return { values: shared, found: Object.keys(shared), source: "share" };
  const t = String(text || "").replace(/^﻿/, "").trim();
  if (t.startsWith("{")) {
    try {
      let o = JSON.parse(t);
      if (o?.format === RECIPE_FORMAT || o?.recipe) o = o.recipe;
      if (o?.v === 1 && o.film_simulation) return fromOfr(o);
      if (o && typeof o === "object" && o.filmSim) return { values: o, found: Object.keys(o).filter((k) => k in DEFAULT_RECIPE), source: "json" };
    } catch {
      /* not JSON after all: read it as text */
    }
  }
  if (/<ConversionProfile[\s>]/i.test(t)) return parseFP(t);
  return parseText(text, opts);
}
