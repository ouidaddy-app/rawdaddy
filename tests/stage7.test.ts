import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyEdit, migrate, neutral, setParam } from "../src/edit/model";
import { applyRange, frameAspect, geometryWeights, hasEffect, localParams, newMask, normalizeMasks } from "../src/edit/masks";
import { applyMasks } from "../src/edit/render.worker";
import { bakeLut } from "../src/edit/color";
import { applyLut } from "../src/engine/lut";
import { pasteInto } from "../src/edit/paste";
import { DEFAULT_RAW, normalizeRaw } from "../src/raw/dev";
import { isRawFile, RAW_EXT } from "../src/raw/raw";
import { capsOf, normalizeRecipe } from "../src/fuji/recipe";
import { readCameraSettings, NotFujiError } from "../src/fuji/exif";

const FULL = { x: 0, y: 0, w: 1, h: 1 };

test("linear mask: full effect before the start, none past the end", () => {
  const m = newMask("linear", "g");
  const w = geometryWeights(m, 10, 20, FULL, 0.5);
  assert.equal(w[0], 1); // top row, above the start line
  assert.equal(w[19 * 10], 0); // bottom row, past the end
  const mid = w[Math.round(0.35 * 20) * 10];
  assert.ok(mid > 0.2 && mid < 0.8, `mid ${mid}`);
  const inv = geometryWeights({ ...m, invert: true }, 10, 20, FULL, 0.5);
  assert.equal(inv[0], 0);
});

test("radial mask: inside, feathered edge, outside; crop doesn't move it on the photo", () => {
  const m = { ...newMask("radial", "r"), feather: 0 } as ReturnType<typeof newMask>;
  const w = geometryWeights(m, 21, 21, FULL, 1);
  assert.equal(w[10 * 21 + 10], 1);
  assert.equal(w[0], 0);
  // the same frame point (the centre) seen through a crop of the left half
  const crop = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
  const c = geometryWeights(m, 21, 21, crop, 1);
  assert.equal(c[10 * 21 + 10], 1);
  assert.ok(Math.abs(frameAspect(300, 200, { x: 0, y: 0, w: 0.5, h: 1 }) - 3) < 1e-9);
});

test("brightness range narrows a mask to shadows", () => {
  const w = new Float32Array([1, 1]);
  const src = new Uint8ClampedArray([20, 20, 20, 255, 240, 240, 240, 255]);
  applyRange(w, src, { lo: 0, hi: 30 });
  assert.equal(w[0], 1);
  assert.equal(w[1], 0);
});

test("masks: validation, migration and local parameters", () => {
  const ms = normalizeMasks([{ kind: "radial", rx: 9, adj: { exposure: 12, temp: "40" } }, { kind: "triangle" }, null]);
  assert.equal(ms.length, 1);
  assert.equal(ms[0].adj.exposure, 4);
  assert.equal(ms[0].adj.temp, 40);
  assert.equal((ms[0] as { rx: number }).rx, 2);
  assert.ok(hasEffect(ms[0]));
  assert.ok(!hasEffect({ ...ms[0], on: false }));
  const e = migrate({ params: {}, masks: ms, raw: { wb: "auto", highlights: "nope" } });
  assert.equal(e.masks.length, 1);
  assert.deepEqual(e.raw, { wb: "auto", highlights: "clip" });
  assert.deepEqual(migrate({ params: {} }).masks, []);
  assert.equal(migrate({ params: {} }).raw, undefined);
  const p = localParams({ ...neutral(), exposure: 4.5, contrast: 90 }, { ...ms[0].adj, contrast: 30 });
  assert.equal(p.exposure, 5);
  assert.equal(p.contrast, 100);
  assert.deepEqual(normalizeRaw(null), DEFAULT_RAW);
});

test("a mask brightens only where it reaches", () => {
  const w = 8, h = 8;
  const px = new Uint8ClampedArray(w * h * 4).fill(100);
  for (let i = 3; i < px.length; i += 4) px[i] = 255;
  const src = px.slice();
  const p = neutral();
  applyLut(px, bakeLut(p, 17), 17);
  const before = px.slice();
  const m = { ...newMask("linear", "g"), x0: 0.5, y0: 0.45, x1: 0.5, y1: 0.55 };
  m.adj.exposure = 1;
  applyMasks(px, src, w, h, p, [m], 17);
  assert.ok(px[0] > before[0] + 30, `top ${px[0]} vs ${before[0]}`); // first row: inside
  assert.equal(px[(w * h - 1) * 4], before[(w * h - 1) * 4]); // last row: untouched
});

test("pasting settings keeps the target's framing unless asked", () => {
  let a = emptyEdit();
  a = setParam(a, "contrast", 30);
  a = setParam(a, "crop", { x: 0.1, y: 0.1, w: 0.5, h: 0.5 });
  a = { ...a, masks: [newMask("radial", "r")] };
  let b = setParam(emptyEdit(DEFAULT_RAW), "rotate", 90);
  b = { ...b, raw: { wb: "auto", highlights: "clip" } };
  const out = pasteInto(b, a, { geometry: false, masks: true });
  assert.equal(out.params.contrast, 30);
  assert.equal(out.params.rotate, 90);
  assert.deepEqual(out.params.crop, FULL);
  assert.equal(out.masks.length, 1);
  assert.notEqual(out.masks[0].id, a.masks[0].id);
  assert.deepEqual(out.raw, { wb: "auto", highlights: "clip" }); // the clip has no RAW settings: keep the target's
  const all = pasteInto(b, a, { geometry: true, masks: false });
  assert.deepEqual(all.params.crop, a.params.crop);
  assert.equal(all.masks.length, 0);
});

test("RAW files are recognised by name and by their first bytes", async () => {
  assert.ok(RAW_EXT.test("DSCF0630.RAF") && RAW_EXT.test("a.cr3") && RAW_EXT.test("x.DNG"));
  assert.ok(!RAW_EXT.test("photo.jpg"));
  const raf = new File([new TextEncoder().encode("FUJIFILMCCD-RAW 0201")], "noname");
  assert.ok(await isRawFile(new Blob([await raf.arrayBuffer()])));
  assert.ok(!(await isRawFile(new File([new Uint8Array([0xff, 0xd8, 0xff])], "a.jpg"))));
});

test("cameras: each generation offers its own settings", () => {
  assert.equal(capsOf("X-T5").gen, "x5");
  assert.ok(capsOf("FUJIFILM X-T5").sims.includes("reala-ace"));
  assert.ok(!capsOf("X-T4").sims.includes("nostalgic-neg"));
  assert.ok(capsOf("X-T4").sims.includes("bleach-bypass"));
  assert.ok(!capsOf("X100V").sims.includes("bleach-bypass"));
  assert.ok(!capsOf("X-T3").grainSize);
  assert.ok(!capsOf("X-Pro2").sims.includes("eterna"));
  assert.ok(capsOf("X-H1").sims.includes("eterna"));
  const r = normalizeRecipe({ camera: "X-T3", highlight: 1.5, clarity: 3, colorChromeFxBlue: "strong", grainSize: "large" });
  assert.equal(r.highlight, 2);
  assert.equal(r.clarity, 0);
  assert.equal(r.colorChromeFxBlue, "off");
  assert.equal(normalizeRecipe({ camera: "X-T5", highlight: 1.5, clarity: 3 }).clarity, 3);
});

/* a minimal JPEG with EXIF and a Fujifilm maker note, built byte by byte */
function fujiJpeg(): Uint8Array {
  const tags: [number, number, number, number | number[]][] = [
    // tag, type, count, value (inline) or [values] stored after the IFD
    [0x1002, 3, 1, 0x100], // daylight
    [0x1003, 3, 1, 0xe0], // colour +4
    [0x1001, 3, 1, 0x02], // sharpness -2
    [0x100a, 9, 2, [60, -140]], // WB shift R+3 B-7
    [0x100e, 3, 1, 0x2e0], // NR -4
    [0x100f, 9, 1, -3000], // clarity -3
    [0x1040, 9, 1, 32], // shadow -2
    [0x1041, 9, 1, -8], // highlight +0.5
    [0x1047, 9, 1, 64], // grain strong
    [0x1048, 9, 1, 32], // colour chrome weak
    [0x104c, 3, 1, 32], // grain large
    [0x1401, 3, 1, 0x600], // classic chrome
    [0x1402, 3, 1, 1], // manual DR
    [0x1403, 3, 1, 200], // DR200
  ];
  const ifdAt = 12, ifdLen = 2 + tags.length * 12 + 4;
  const mn = new DataView(new ArrayBuffer(ifdAt + ifdLen + 8));
  "FUJIFILM".split("").forEach((c, i) => mn.setUint8(i, c.charCodeAt(0)));
  mn.setUint32(8, ifdAt, true);
  mn.setUint16(ifdAt, tags.length, true);
  tags.forEach(([tag, type, count, v], i) => {
    const e = ifdAt + 2 + i * 12;
    mn.setUint16(e, tag, true);
    mn.setUint16(e + 2, type, true);
    mn.setUint32(e + 4, count, true);
    if (Array.isArray(v)) {
      const at = ifdAt + ifdLen;
      mn.setUint32(e + 8, at, true);
      mn.setInt32(at, v[0], true);
      mn.setInt32(at + 4, v[1], true);
    } else if (type === 3) mn.setUint16(e + 8, v, true);
    else mn.setInt32(e + 8, v, true);
  });
  const note = new Uint8Array(mn.buffer);

  // TIFF: header, IFD0 (Make, Model, ExifIFD), Exif IFD (ExposureBias, MakerNote), then data
  const make = "FUJIFILM\0", model = "X-T5\0";
  const ifd0 = 8, ifd0Len = 2 + 3 * 12 + 4;
  const exifAt = ifd0 + ifd0Len, exifLen = 2 + 2 * 12 + 4;
  const makeAt = exifAt + exifLen, modelAt = makeAt + make.length, biasAt = modelAt + model.length, noteAt = biasAt + 8;
  const t = new DataView(new ArrayBuffer(noteAt + note.length));
  t.setUint16(0, 0x4949);
  t.setUint16(2, 42, true);
  t.setUint32(4, ifd0, true);
  const entry = (at: number, tag: number, type: number, count: number, val: number) => {
    t.setUint16(at, tag, true);
    t.setUint16(at + 2, type, true);
    t.setUint32(at + 4, count, true);
    t.setUint32(at + 8, val, true);
  };
  t.setUint16(ifd0, 3, true);
  entry(ifd0 + 2, 0x010f, 2, make.length, makeAt);
  entry(ifd0 + 14, 0x0110, 2, model.length, modelAt);
  entry(ifd0 + 26, 0x8769, 4, 1, exifAt);
  t.setUint16(exifAt, 2, true);
  entry(exifAt + 2, 0x9204, 10, 1, biasAt);
  entry(exifAt + 14, 0x927c, 7, note.length, noteAt);
  [...make].forEach((c, i) => t.setUint8(makeAt + i, c.charCodeAt(0)));
  [...model].forEach((c, i) => t.setUint8(modelAt + i, c.charCodeAt(0)));
  t.setInt32(biasAt, -2, true);
  t.setInt32(biasAt + 4, 3, true);
  new Uint8Array(t.buffer).set(note, noteAt);
  const tiff = new Uint8Array(t.buffer);

  const app1 = new Uint8Array(4 + 6 + tiff.length);
  app1.set([0xff, 0xe1, ((app1.length - 2) >> 8) & 0xff, (app1.length - 2) & 0xff]);
  app1.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4);
  app1.set(tiff, 10);
  const out = new Uint8Array(2 + app1.length + 2);
  out.set([0xff, 0xd8]);
  out.set(app1, 2);
  out.set([0xff, 0xd9], 2 + app1.length);
  return out;
}

test("camera settings are read from a Fujifilm photo's maker note", async () => {
  const cs = await readCameraSettings(new Blob([fujiJpeg() as Uint8Array<ArrayBuffer>]));
  const r = cs.recipe;
  assert.equal(cs.model, "X-T5");
  assert.equal(r.filmSim, "classic-chrome");
  assert.equal(r.color, 4);
  assert.equal(r.sharpness, -2);
  assert.equal(r.wbShiftRed, 3);
  assert.equal(r.wbShiftBlue, -7);
  assert.equal(r.whiteBalance, "daylight");
  assert.equal(r.noiseReduction, -4);
  assert.equal(r.clarity, -3);
  assert.equal(r.shadow, -2);
  assert.equal(r.highlight, 0.5);
  assert.equal(r.grainEffect, "strong");
  assert.equal(r.grainSize, "large");
  assert.equal(r.colorChromeEffect, "weak");
  assert.equal(r.dynamicRange, "dr200");
  assert.equal(r.dRangePriority, "off");
  assert.equal(r.exposureComp, "−2/3");
  await assert.rejects(readCameraSettings(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])])), NotFujiError);
});
