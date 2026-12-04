import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyLook, atIntensity, bakeLook, changedKeys, effective, emptyEdit, migrate, neutral, normalize, pick, setParam } from "../src/edit/model";
import { bakeLut, colorTransform, toneTable } from "../src/edit/color";
import { applySpatial } from "../src/edit/spatial";
import { coverScale, fitCrop, outputSize } from "../src/edit/geometry";
import { readPreset, writePreset } from "../src/edit/xmpPreset";
import { BUILTINS } from "../src/edit/builtins";
import { normalizeRecipe, recipeToLook, STARTERS } from "../src/fuji/recipe";
import { fromOfr, parseAny, parseFP, parseText, toOfr } from "../src/fuji/parse";
import { recipeToCube, recipeToXmp } from "../src/fuji/convert";

const maxDiff = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
};
const identity = (n: number) => {
  const l = new Float32Array(n ** 3 * 3);
  let o = 0;
  for (let r = 0; r < n; r++) for (let g = 0; g < n; g++) for (let b = 0; b < n; b++) { l[o++] = r / (n - 1); l[o++] = g / (n - 1); l[o++] = b / (n - 1); }
  return l;
};

/* ---------- edit model ---------- */

test("no adjustment renders the photo unchanged", () => {
  assert.equal(toneTable(neutral()), null);
  assert.ok(maxDiff(bakeLut(neutral(), 17), identity(17)) < 1e-6);
});

test("normalize clamps, fills and drops unknown keys", () => {
  const p = normalize({ exposure: 9, hue: [200], curve: [[255, 255], [0, 10], [0, 20]], rotate: 91, nonsense: 1 } as never);
  assert.equal(p.exposure, 5);
  assert.deepEqual(p.hue, [100, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(p.curve, [[0, 10], [255, 255]]);
  assert.equal(p.rotate, 90);
  assert.ok(!("nonsense" in p));
});

test("intensity interpolates values, not pixels", () => {
  const half = atIntensity({ exposure: 1, curve: [[0, 40], [255, 255]], mono: true, grade: { ...neutral().grade, shadows: { h: 200, s: 40, l: 0 } } }, 0.5);
  assert.equal(half.exposure, 0.5);
  assert.deepEqual(half.curve, [[0, 20], [255, 255]]);
  assert.equal(half.mono, true);
  assert.equal(half.grade!.shadows.h, 200);
  assert.equal(half.grade!.shadows.s, 20);
  assert.equal(atIntensity({ contrast: 30 }, 0).contrast, 0);
});

test("a look follows its slider until a value is changed by hand", () => {
  let e = applyLook(emptyEdit(), { kind: "preset", id: "x", name: "X", values: { contrast: 40, saturation: -20 } }, 0.5);
  assert.equal(effective(e).contrast, 20);
  e = setParam(e, "contrast", 5);
  assert.equal(effective(e).contrast, 5);
  assert.equal(effective(e).saturation, -10);
  e = bakeLook(e);
  assert.equal(e.look, null);
  assert.equal(e.params.saturation, -10);
  assert.deepEqual(changedKeys(pick(e.params, ["tone"])), ["contrast"]);
});

test("migrate accepts junk and old records", () => {
  const e = migrate({ params: { exposure: "0.5" }, look: { kind: "recipe", amount: 7, values: { tint: 3 } } });
  assert.equal(e.params.exposure, 0.5);
  assert.equal(e.look!.amount, 1);
  assert.equal(migrate(null).params.contrast, 0);
});

test("tone sliders move tones the right way and keep the curve monotone", () => {
  const f = (p: Partial<ReturnType<typeof neutral>>) => {
    const t = colorTransform({ ...neutral(), ...p }), o = [0, 0, 0];
    return (v: number) => (t(v, v, v, o), o[0]);
  };
  assert.ok(f({ exposure: 1 })(0.4) > 0.5);
  assert.ok(f({ shadows: 80 })(0.25) > 0.28);
  assert.ok(f({ highlights: -80 })(0.75) < 0.72);
  assert.ok(f({ blacks: 60 })(0) > 0.04);
  const c = f({ contrast: 60 });
  assert.ok(c(0.25) < 0.25 && c(0.75) > 0.75);
  const t = toneTable({ ...neutral(), contrast: 100, highlights: 100, shadows: -100, whites: -100, blacks: 100 })!;
  for (let i = 1; i < t.length; i++) assert.ok(t[i] >= t[i - 1]);
});

test("white balance warms and cools without changing brightness much", () => {
  const t = colorTransform({ ...neutral(), temp: 50 }), o = [0, 0, 0];
  t(0.5, 0.5, 0.5, o);
  assert.ok(o[0] > o[2]);
  assert.ok(Math.abs(0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2] - 0.5) < 0.03);
});

test("black and white is grey", () => {
  const t = colorTransform({ ...neutral(), mono: true }), o = [0, 0, 0];
  t(0.8, 0.2, 0.1, o);
  assert.ok(Math.abs(o[0] - o[1]) < 1e-9 && Math.abs(o[1] - o[2]) < 1e-9);
});

test("spatial effects are deterministic and leave flat grey alone without them", () => {
  const w = 64, h = 48, px = new Uint8ClampedArray(w * h * 4).fill(128);
  applySpatial(px, w, h, neutral());
  assert.ok(px.every((v) => v === 128));
  const a = new Uint8ClampedArray(w * h * 4).fill(128), b = new Uint8ClampedArray(w * h * 4).fill(128);
  const p = { ...neutral(), grain: { amount: 50, size: 30, roughness: 50 }, vignette: { amount: -50, midpoint: 50, feather: 50 } };
  applySpatial(a, w, h, p);
  applySpatial(b, w, h, p);
  assert.deepEqual(a, b);
  assert.ok(a[0] < 128); // corner darkened
});

test("geometry: cover scale, crop ratios, output size", () => {
  assert.equal(coverScale(400, 300, 0), 1);
  assert.ok(coverScale(400, 300, 10) > 1.2);
  const c = fitCrop({ x: 0, y: 0, w: 1, h: 1 }, 1, 400, 300);
  assert.ok(Math.abs(c.w * 400 - c.h * 300) < 1e-6 && c.h === 1);
  assert.deepEqual(outputSize(4000, 3000, { ...neutral(), rotate: 90 }, 1000), { width: 750, height: 1000, scale: 0.25 });
});

/* ---------- presets ---------- */

const XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
 <rdf:Description rdf:about="" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   crs:PresetType="Normal" crs:Version="16.0" crs:ProcessVersion="15.4" crs:Exposure2012="+0.35" crs:Contrast2012="+18"
   crs:Highlights2012="-40" crs:Temperature="6500" crs:Tint="+12" crs:Texture="+10" crs:Dehaze="+5"
   crs:HueAdjustmentGreen="-30" crs:SaturationAdjustmentBlue="-20" crs:ConvertToGrayscale="False"
   crs:SplitToningShadowHue="200" crs:SplitToningShadowSaturation="25" crs:GrainAmount="20" crs:LuminanceSmoothing="10"
   crs:CameraProfile="Adobe Color" crs:HasSettings="True">
  <crs:Name><rdf:Alt><rdf:li xml:lang="x-default">Test &amp; Co</rdf:li></rdf:Alt></crs:Name>
  <crs:Group><rdf:Alt><rdf:li xml:lang="x-default">Mine</rdf:li></rdf:Alt></crs:Group>
  <crs:ToneCurvePV2012><rdf:Seq><rdf:li>0, 20</rdf:li><rdf:li>128, 135</rdf:li><rdf:li>255, 250</rdf:li></rdf:Seq></crs:ToneCurvePV2012>
  <crs:MaskGroupBasedCorrections><rdf:Seq><rdf:li><rdf:Description crs:Exposure2012="2"/></rdf:li></rdf:Seq></crs:MaskGroupBasedCorrections>
 </rdf:Description></rdf:RDF></x:xmpmeta>`;

test("XMP import maps what it can and reports the rest honestly", () => {
  const r = readPreset(XMP, "test.xmp");
  assert.equal(r.name, "Test & Co");
  assert.equal(r.group, "Mine");
  assert.equal(r.values.exposure, 0.35);
  assert.equal(r.values.contrast, 18);
  assert.deepEqual(r.values.curve, [[0, 20], [128, 135], [255, 250]]);
  assert.equal(r.values.hue![3], -30);
  assert.equal(r.values.grade!.shadows.s, 25);
  assert.ok(r.values.temp! > 0);
  const st = Object.fromEntries(r.report.map((l) => [l.field, l.status]));
  assert.equal(st.Exposure2012, "mapped");
  assert.equal(st.Highlights2012, "approximated");
  assert.equal(st.Temperature, "approximated");
  assert.equal(st.Texture, "unsupported");
  assert.equal(st.LuminanceSmoothing, "approximated"); // RAW noise reduction since v0.13
  assert.equal(st.CameraProfile, "unsupported");
  assert.equal(st.Masks, "unsupported");
  assert.equal(st.Version, "ignored");
  // the mask's own Exposure2012 must not leak into the preset
  assert.equal(r.values.exposure, 0.35);
});

test("XMP round trip keeps every supported value", () => {
  for (const b of BUILTINS) {
    const back = readPreset(writePreset(b.values, { name: b.name }), "x.xmp");
    for (const [k, v] of Object.entries(b.values)) {
      const got = (back.values as Record<string, unknown>)[k];
      assert.deepEqual(JSON.parse(JSON.stringify(got)), JSON.parse(JSON.stringify(normalize({ [k]: v })[k as "contrast"])), `${b.name} ${k}`);
    }
    assert.ok(back.report.every((l) => l.status !== "unsupported"), b.name);
  }
});

test(".lrtemplate import", () => {
  const lr = `s = { id = "X", internalName = "Old Look", title = ZSTR "$$$/AgPreset/X=Old Look", type = "Develop",
    value = { settings = { Exposure2012 = 0.5, Contrast2012 = 20, ToneCurvePV2012 = { 0, 10, 255, 255, }, ConvertToGrayscale = true, Dehaze = 3, }, uuid = "Y" }, version = 0 }`;
  const r = readPreset(lr, "old.lrtemplate");
  assert.equal(r.format, "lrtemplate");
  assert.equal(r.name, "Old Look");
  assert.equal(r.values.exposure, 0.5);
  assert.equal(r.values.mono, true);
  assert.deepEqual(r.values.curve, [[0, 10], [255, 255]]);
  assert.ok(r.report.some((l) => l.field === "Dehaze" && l.status === "unsupported"));
});

test("not a preset is refused", () => {
  assert.throws(() => readPreset("hello", "a.xmp"));
});

/* ---------- Fujifilm recipes ---------- */

test("recipe text, with labels and values on the same or next line", () => {
  const a = parseText("Harbour Chrome — by Remi\nFilm Simulation: Classic Chrome\nDynamic Range: DR200\nWhite Balance: Daylight, +3 Red & -4 Blue\nHighlight: -1\nShadow: +1.5\nColor: +2\nGrain Effect: Weak, Small\nColor Chrome Effect: Strong\nClarity: −2")!;
  assert.equal(a.values.name, "Harbour Chrome");
  assert.equal(a.values.author, "Remi");
  const r = normalizeRecipe(a.values);
  assert.equal(r.filmSim, "classic-chrome");
  assert.equal(r.dynamicRange, "dr200");
  assert.equal(r.whiteBalance, "daylight");
  assert.equal(r.wbShiftRed, 3);
  assert.equal(r.wbShiftBlue, -4);
  assert.equal(r.shadow, 1.5);
  assert.equal(r.grainSize, "small");
  assert.equal(r.clarity, -2);
  const ocr = parseText("Film Simulation   Dynamic Range\nClassic Neg.   DR400\nWhite Balance\n5200K", { ocr: true })!;
  assert.equal(ocr.values.filmSim, "classic-neg");
  assert.equal(ocr.values.dynamicRange, "dr400");
  assert.equal(ocr.values.kelvin, 5200);
});

test("X RAW Studio profiles (.FP1, .FP2)", () => {
  const a = parseFP(readFileSync("tests/fixtures/kodachrome64.FP1", "utf8"))!;
  const r = normalizeRecipe(a.values);
  assert.equal(r.name, "Kodachrome 64");
  assert.equal(r.filmSim, "classic-chrome");
  assert.equal(r.grainEffect, "strong");
  assert.equal(r.wbShiftRed, 2);
  assert.equal(r.wbShiftBlue, -5);
  assert.equal(r.color, 2);
  const b = parseAny(readFileSync("tests/fixtures/DSCF1810.FP2", "utf8"))!;
  assert.equal(b.source, "fp");
  assert.ok(b.found.includes("filmSim"));
});

test("Open Fuji Recipe round trip", () => {
  for (const s of STARTERS) {
    const back = normalizeRecipe({ ...fromOfr(toOfr(s))!.values, author: s.author, notes: s.notes, name: s.name });
    for (const k of ["filmSim", "dynamicRange", "grainEffect", "whiteBalance", "wbShiftRed", "wbShiftBlue", "highlight", "shadow", "clarity", "sharpness", "noiseReduction"] as const)
      assert.equal(back[k], s[k], `${s.name} ${k}`);
  }
});

test("recipe → look, XMP and .cube", () => {
  const r = STARTERS[0];
  const look = recipeToLook(r);
  assert.ok(look.values.saturation! < 0);
  const { xmp, report } = recipeToXmp(r, "fuji");
  assert.match(xmp, /crs:CameraProfile="Camera CLASSIC CHROME"/);
  assert.match(xmp, /crs:WhiteBalance="Custom"/);
  assert.ok(report.length > 3);
  const rendered = recipeToXmp(r, "rendered").xmp;
  assert.match(rendered, /crs:IncrementalTemperature/);
  assert.doesNotMatch(rendered, /crs:CameraProfile/);
  // the emulating preset reads back into the same look
  const back = readPreset(recipeToXmp(r, "raw").xmp, "r.xmp");
  assert.equal(back.values.saturation, look.values.saturation);
  const cube = recipeToCube(r, 17);
  assert.match(cube.cube, /LUT_3D_SIZE 17/);
  assert.ok(cube.report.some((l) => l.setting === "Grain Effect" && l.level === "omitted"));
  // a mono recipe gives grey
  const mono = recipeToCube(STARTERS[3], 9).lut;
  for (let i = 0; i < mono.length; i += 3) assert.ok(Math.abs(mono[i] - mono[i + 1]) < 0.02 && Math.abs(mono[i + 1] - mono[i + 2]) < 0.02);
});
