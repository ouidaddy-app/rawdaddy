import { test } from "node:test";
import assert from "node:assert/strict";
import { calibration, colorTransform } from "../src/edit/color";
import { NO_CALIB, neutral } from "../src/edit/model";
import { readPreset, writePreset } from "../src/edit/xmpPreset";

test("calibration: off is nothing; greys stay grey; hue and saturation move the primaries", () => {
  assert.equal(calibration(NO_CALIB), null);
  const f = calibration({ ...NO_CALIB, redHue: 50, redSat: 40, blueHue: -30, greenSat: -50 })!;
  for (const v of [0.05, 0.2, 0.6, 1]) {
    const [r, g, b] = f(v, v, v);
    assert.ok(Math.abs(r - v) < 1e-9 && Math.abs(g - v) < 1e-9 && Math.abs(b - v) < 1e-9, `grey ${v}`);
  }
  // red hue +: pure red leans towards yellow (more green than blue)
  const [, g1, b1] = calibration({ ...NO_CALIB, redHue: 60 })!(1, 0, 0);
  assert.ok(g1 > b1, `${g1} ${b1}`);
  // red saturation −: red gets closer to grey
  const sat = (c: number[]) => Math.max(...c) - Math.min(...c);
  assert.ok(sat(calibration({ ...NO_CALIB, redSat: -60 })!(0.8, 0.2, 0.2)) < sat([0.8, 0.2, 0.2]));
  // shadow tint +: magenta in the shadows, little change in the highlights
  const t = calibration({ ...NO_CALIB, shadowTint: 80 })!;
  const [r2, g2] = t(0.05, 0.05, 0.05);
  assert.ok(g2 < r2, "magenta shadows");
  const [r3, g3] = t(0.9, 0.9, 0.9);
  assert.ok(Math.abs(g3 - r3) < 0.01, "highlights nearly untouched");
});

test("calibration: read from a preset, used by the colour, written back", () => {
  const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/" crs:RedHue="+10" crs:BlueSaturation="-20" crs:ShadowTint="-2"/></rdf:RDF></x:xmpmeta>`;
  const r = readPreset(xmp, "c.xmp");
  assert.deepEqual(r.values.calib, { ...NO_CALIB, redHue: 10, blueSat: -20, shadowTint: -2 });
  assert.ok(r.report.filter((l) => /Hue|Saturation|Tint/.test(l.field)).every((l) => l.status === "approximated"));
  const out = new Float32Array(3);
  colorTransform({ ...neutral(), calib: r.values.calib! })(0.9, 0.1, 0.1, out);
  assert.ok(out[1] > 0.1, "red leans orange");
  assert.match(writePreset(r.values, { name: "c" }), /crs:RedHue="\+10"/);
});
