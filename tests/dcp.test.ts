/**
 * Camera-profile converter tests. Run with `npm test`.
 * Uses synthetic profiles built here, so no Adobe files are needed. Parity with Extra Sauce's Python was
 * checked separately on real-world profiles.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SRATIONAL, floatEntry, longEntry, readDcp, textEntry, writeDcp, type RawEntries, type RawEntry } from "../src/engine/dcp/file.ts";
import { prepare, randomUniform, validateProfile, writeProfile } from "../src/engine/dcp/transfer.ts";
import { closestSource, parseStdName, seqRatio } from "../src/engine/dcp/cameras.ts";

function srational(values: number[]): RawEntry {
  const data = new Uint8Array(values.length * 8);
  const dv = new DataView(data.buffer);
  values.forEach((v, i) => { dv.setInt32(i * 8, Math.round(v * 10000), true); dv.setInt32(i * 8 + 4, 10000, true); });
  return { type: SRATIONAL, count: values.length, data };
}

/** A plausible Adobe-Standard-like profile: forward matrix + a gentle 6x6x3 calibration table. */
function makeStd(camera: string, twist: number): Uint8Array {
  const [nh, ns, nv] = [6, 6, 3];
  const hsm: number[] = [];
  for (let v = 0; v < nv; v++) for (let h = 0; h < nh; h++) for (let s = 0; s < ns; s++)
    hsm.push(twist * Math.sin((h / nh) * 2 * Math.PI) * (s / (ns - 1)), 1 + 0.05 * twist * Math.cos((h / nh) * 2 * Math.PI) * (s / (ns - 1)), 1);
  const e: RawEntries = new Map();
  e.set(50708, textEntry(camera));
  e.set(50936, textEntry("Adobe Standard"));
  e.set(50721, srational([0.8, -0.2, -0.05, -0.4, 1.2, 0.2, -0.1, 0.2, 0.6]));
  e.set(50778, longEntry(21));
  e.set(50964, srational([0.65 + 0.01 * twist, 0.2, 0.1, 0.27, 0.72, 0.01, 0.03, 0.0, 0.79]));
  e.set(50937, longEntry(nh, ns, nv));
  e.set(50938, floatEntry(hsm));
  return writeDcp(e);
}

/** A look made for `camera`: its Adobe Standard plus a warm, desaturating look table and a soft curve. */
function makeLook(camera: string, std: Uint8Array, name: string): Uint8Array {
  const e = readDcp(std).raw;
  const [nh, ns, nv] = [12, 6, 6];
  const t: number[] = [];
  for (let v = 0; v < nv; v++) for (let h = 0; h < nh; h++) for (let s = 0; s < ns; s++)
    t.push(6 * Math.sin((h / nh) * 2 * Math.PI) * (s / (ns - 1)), 1 - 0.2 * (s / (ns - 1)), 1 - 0.05 * (v / (nv - 1)));
  const curve: number[] = [];
  for (let i = 0; i <= 16; i++) { const x = i / 16; curve.push(x, 0.04 + 0.92 * (x * x * (3 - 2 * x) * 0.5 + x * 0.5)); }
  e.set(50708, textEntry(camera));
  e.set(50936, textEntry(name));
  e.set(50981, longEntry(nh, ns, nv));
  e.set(50982, floatEntry(t));
  e.set(51108, longEntry(1));
  e.set(50940, floatEntry(curve));
  return writeDcp(e);
}

const small = { fit: randomUniform(30000 * 3, 11), check: randomUniform(8000 * 3, 7) };

test("DCP file round trip, including a non-ASCII name stored as UTF-8 bytes", () => {
  const std = makeStd("Fujifilm X-T2", 1);
  const look = makeLook("Fujifilm X-T2", std, "Portra 400⁺¹");
  const { info, raw } = readDcp(look);
  assert.equal(info.ProfileName, "Portra 400⁺¹");
  assert.equal(raw.get(50936)!.type, 1, "non-ASCII names are written as BYTE");
  assert.equal(info.UniqueCameraModel, "Fujifilm X-T2");
  assert.deepEqual([...writeDcp(raw)], [...look], "re-writing the same entries gives the same bytes");
});

test("a look converts to another camera, checks out accurate and valid", () => {
  const stdA = makeStd("Fujifilm X-T2", 1), stdB = makeStd("Fujifilm X-T5", -2);
  const look = makeLook("Fujifilm X-T2", stdA, "Test Film");
  const src = prepare(look, stdA, small);
  assert.equal(src.name, "Test Film");
  assert.equal(src.table.length, 90 * 25 * 16 * 3);
  assert.ok(src.accuracy.mean < 1.5, `accuracy check ${src.accuracy.mean} ΔE should be excellent`);
  const out = writeProfile(src, stdB);
  assert.deepEqual(validateProfile(out, { camera: "Fujifilm X-T5", name: "Test Film" }), []);
  const info = readDcp(out).info;
  assert.equal(info.UniqueCameraModel, "Fujifilm X-T5");
  assert.match(String(info.ProfileCopyright), /Converted from Test Film \(Fujifilm X-T2\)/);
});

test("validation catches a broken profile", () => {
  const std = makeStd("Nikon Z 8", 0);
  assert.ok(validateProfile(std, { camera: "Nikon Z 8", name: "Anything" }).length > 0);
  assert.ok(validateProfile(new Uint8Array([1, 2, 3]), { camera: "x", name: "y" }).length > 0);
});

test("source version picker matches Extra Sauce", () => {
  const cases: [string, string[], string][] = [["Panasonic DC-S5M2", ["Canon EOS 5D Mark III", "Nikon D750", "Sony ILCE-7M3", "Sony ILCE-7RM2", "Fujifilm X-T3", "Fujifilm X-T2", "Fujifilm X100F", "Fujifilm X-T1", "Fujifilm X-E2"], "Sony ILCE-7RM2"], ["Panasonic DC-S5M2", ["Canon EOS R", "Canon EOS 80D", "Nikon D850", "Nikon D750", "Nikon Z 6", "Fujifilm X100F"], "Canon EOS R"], ["Canon EOS R5", ["Canon EOS R", "Canon EOS 5D Mark III", "Canon EOS 80D", "Nikon D750", "Nikon D7200", "Sony ILCE-7M3", "Fujifilm X100F", "Fujifilm X-E2"], "Canon EOS R"], ["Canon EOS R6 Mark II", ["Canon EOS 5D Mark IV", "Canon EOS 80D", "Nikon D750", "Fujifilm X-T3", "Fujifilm X100F"], "Canon EOS 5D Mark IV"], ["OM Digital Solutions OM-1", ["Canon EOS R", "Canon EOS 5D Mark IV", "Canon EOS 5D Mark III", "Canon EOS 6D", "Canon EOS 80D", "Nikon D850", "Nikon D750", "Nikon Z 6", "Nikon D7200", "Sony ILCE-7M3", "Sony ILCE-7RM2", "Sony ILCE-6000", "Fujifilm X-T3", "Fujifilm X-T2", "Fujifilm X100F", "Fujifilm X-T1", "Fujifilm X-E2"], "Canon EOS R"], ["Nikon Zf", ["Canon EOS 5D Mark III", "Canon EOS 6D", "Nikon D7200", "Sony ILCE-7M3", "Sony ILCE-7RM2", "Sony ILCE-6000", "Fujifilm X-T3", "Fujifilm X100F", "Fujifilm X-T1"], "Nikon D7200"], ["Panasonic DC-S5M2", ["Canon EOS R", "Canon EOS 5D Mark IV", "Canon EOS 6D", "Nikon D750", "Nikon Z 6", "Fujifilm X100F"], "Canon EOS 5D Mark IV"], ["Canon EOS 5D Mark II", ["Canon EOS R", "Canon EOS 6D", "Nikon D850", "Nikon D750", "Sony ILCE-6000", "Fujifilm X-E2"], "Canon EOS R"]];
  for (const [target, cams, pick] of cases) assert.equal(closestSource(target, cams), pick, target);
  assert.equal(seqRatio("abcd", "bcde"), 0.75);
});

test("Adobe Standard file names", () => {
  assert.deepEqual(parseStdName("Fujifilm X-T5 Adobe Standard.dcp"), { model: "Fujifilm X-T5", v2: false });
  assert.deepEqual(parseStdName("Canon EOS R5 Adobe Standard v2.dcp"), { model: "Canon EOS R5", v2: true });
  assert.equal(parseStdName("Portra 400.dcp"), null);
});
