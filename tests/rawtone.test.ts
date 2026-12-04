import { test } from "node:test";
import assert from "node:assert/strict";
import { neutral } from "../src/edit/model";
import { autoScale, hsGain, lutParamsForRaw, rawBase, shrinkLinear, toneCurve, toneKey, toneOf } from "../src/raw/tone";

const px = (rgb: number[], t = {}, scale = 1) => Array.from(rawBase(Uint16Array.from(rgb), rgb.length / 3, 1, { ...toneOf(neutral()), ...t }, scale)).filter((_, i) => i % 4 !== 3);

test("the tone curve rolls into white instead of clipping, and stays monotone", () => {
  const f = toneCurve(neutral());
  assert.equal(f(0), 0);
  assert.ok(f(1) > 0.9 && f(1) < 0.97, `f(1) ${f(1)}`);
  assert.ok(f(2) > f(1) && f(2) <= 1);
  let prev = -1;
  for (let x = 0; x <= 4; x += 0.01) {
    const y = f(x);
    assert.ok(y >= prev - 1e-9);
    prev = y;
  }
});

test("Highlights −100 brings values above white back into range; Shadows lifts the dark end", () => {
  const h = hsGain({ highlights: -100, shadows: 0 }), s = hsGain({ highlights: 0, shadows: 100 });
  assert.ok(1.6 * h(1.6) < 0.95, `1.6 → ${1.6 * h(1.6)}`);
  assert.ok(Math.abs(h(0.3) - 1) < 1e-9, "mid tones untouched");
  assert.ok(Math.abs(h(0.18) - 1) < 1e-9 && Math.abs(s(0.18) - 1) < 1e-9);
  assert.ok(0.02 * s(0.02) > 0.03, `${0.02 * s(0.02)}`);
  // two highlights the default rendering merges into white stay apart
  const [a] = px([65535, 65535, 65535], {}, 1.6), [b] = px([50000, 50000, 50000], {}, 1.6);
  const [a2] = px([65535, 65535, 65535], { highlights: -100 }, 1.6), [b2] = px([50000, 50000, 50000], { highlights: -100 }, 1.6);
  assert.ok(a2 - b2 > a - b + 5, `${a}-${b} vs ${a2}-${b2}`);
});

test("highlights and shadows keep colours (all channels scale together)", () => {
  const [r, g, b] = px([65535, 52000, 13000], { highlights: -100 }, 1.6);
  const [r0, g0] = px([65535, 52000, 13000], {}, 1.6);
  assert.ok(r < r0 && g < g0);
  assert.ok(r > g && g > b);
});

test("exposure, white balance and the auto scale", () => {
  const [d] = px([10000, 10000, 10000]), [u] = px([10000, 10000, 10000], { exposure: 1 });
  assert.ok(u > d + 20);
  const [r, , b] = px([10000, 10000, 10000], { temp: 50 });
  assert.ok(r > b);
  const lin = new Uint16Array(300 * 3).fill(16384);
  assert.ok(Math.abs(autoScale(lin) - 4) < 0.05, `${autoScale(lin)}`);
});

test("RAW photos skip the tone sliders in the colour LUT, and data shrinks by area", () => {
  const p = { ...neutral(), exposure: 1, highlights: -40, contrast: 20, temp: 10 };
  const q = lutParamsForRaw(p);
  assert.equal(q.exposure, 0);
  assert.equal(q.highlights, 0);
  assert.equal(q.temp, 0);
  assert.equal(q.contrast, 20);
  assert.notEqual(toneKey(p), toneKey(neutral()));
  const s = shrinkLinear(Uint16Array.from([0, 0, 0, 100, 100, 100, 200, 200, 200, 300, 300, 300]), 2, 2, 1);
  assert.equal(s.width, 1);
  assert.equal(s.lin[0], 150);
});

import { sensorBox, unflipBox } from "../src/raw/raw";
import { apply, geometryMatrix, invert, sourceBox } from "../src/edit/geometry";

test("loupe: upright boxes map onto the sensor and back for every flip", () => {
  const W = 6000, H = 4000;
  const b = { x: 100, y: 250, w: 300, h: 200 };
  assert.deepEqual(sensorBox(b, 0, W, H), b);
  // 180°: the box mirrors in both directions
  assert.deepEqual(sensorBox(b, 3, W, H), { x: W - 400, y: H - 450, w: 300, h: 200 });
  for (const f of [0, 3, 5, 6]) assert.deepEqual(unflipBox(sensorBox(b, f, W, H), f, W, H), b);
  // turned 90°: width and height swap on the sensor
  const s6 = sensorBox(b, 6, W, H);
  assert.equal(s6.w, 200);
  assert.equal(s6.h, 300);
});

test("loupe: the geometry maths finds the photo pixels behind an output window", () => {
  const g = { rotate: 90 as const, flipH: true, straighten: 8, aspect: "free" as const, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 } };
  const m = geometryMatrix(1200, 800, g, 400, 720);
  const [x, y] = apply(invert(m), ...apply(m, 300, 200));
  assert.ok(Math.abs(x - 300) < 1e-6 && Math.abs(y - 200) < 1e-6);
  const box = sourceBox(1200, 800, g, 400, 720, { x: 0, y: 0, w: 400, h: 720 }, 0);
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= 1200 && box.y + box.h <= 800);
  // identity geometry: a window maps to the same pixels
  const id = sourceBox(1200, 800, { rotate: 0, flipH: false, straighten: 0, aspect: "original", crop: { x: 0, y: 0, w: 1, h: 1 } }, 1200, 800, { x: 100, y: 50, w: 200, h: 100 }, 0);
  assert.deepEqual(id, { x: 100, y: 50, w: 200, h: 100 });
});
