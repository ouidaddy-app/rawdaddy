import { test } from "node:test";
import assert from "node:assert/strict";
import { oklabToSrgb, srgbToOklab } from "../src/style/oklab";
import { bakeTransfer, fullTransfer, paletteTransfer, pairTransfer, samplePairs, sampleColors } from "../src/style/transfer";

/** A synthetic "photo": a smooth spread of colours. */
function photo(w = 96, h = 64, f: (r: number, g: number, b: number) => [number, number, number] = (r, g, b) => [r, g, b]) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const r = x / (w - 1), g = y / (h - 1), b = ((x * 7 + y * 13) % 97) / 96;
      const o = (y * w + x) * 4, c = f(r, g, b);
      px[o] = c[0] * 255;
      px[o + 1] = c[1] * 255;
      px[o + 2] = c[2] * 255;
      px[o + 3] = 255;
    }
  return px;
}
const warm = (r: number, g: number, b: number): [number, number, number] => [Math.min(1, r * 0.9 + 0.1), g * 0.92 + 0.03, b * 0.75];
const maxDev = (lut: Float32Array, n: number) => {
  let m = 0, i = 0;
  for (let r = 0; r < n; r++) for (let g = 0; g < n; g++) for (let b = 0; b < n; b++) {
    m = Math.max(m, Math.abs(lut[i] - r / (n - 1)), Math.abs(lut[i + 1] - g / (n - 1)), Math.abs(lut[i + 2] - b / (n - 1)));
    i += 3;
  }
  return m;
};

test("Oklab round trip", () => {
  for (const c of [[0, 0, 0], [1, 1, 1], [0.8, 0.2, 0.1], [0.1, 0.5, 0.9]] as const) {
    const back = oklabToSrgb(...srgbToOklab(...c));
    c.forEach((v, i) => assert.ok(Math.abs(back[i] - v) < 1e-4));
  }
});

test("a photo matched to itself changes nothing; strength 0 is identity", () => {
  const s = sampleColors(photo());
  assert.ok(maxDev(bakeTransfer(paletteTransfer(s, s), { tone: 1, strength: 1, n: 9 }), 9) < 0.02);
  const r = sampleColors(photo(96, 64, warm));
  assert.ok(maxDev(bakeTransfer(fullTransfer(s, r), { tone: 1, strength: 0, n: 9 }), 9) < 1e-6);
});

test("palette and full transfer move colours toward the reference", () => {
  const s = sampleColors(photo()), r = sampleColors(photo(96, 64, warm));
  for (const f of [paletteTransfer(s, r), fullTransfer(s, r, 8)]) {
    const lut = bakeTransfer(f, { tone: 1, strength: 1, n: 9 });
    const mid = ((4 * 9 + 4) * 9 + 4) * 3; // grey 0.5
    assert.ok(lut[mid] > lut[mid + 2] + 0.04, "grey should turn warm");
  }
});

test("a before/after pair recovers the edit", () => {
  const a = photo(), b = photo(96, 64, warm);
  const { src, dst } = samplePairs(a, b);
  const lut = bakeTransfer(pairTransfer(src, dst), { tone: 1, strength: 1, n: 9 });
  let err = 0, k = 0, i = 0;
  for (let r = 0; r < 9; r++) for (let g = 0; g < 9; g++) for (let bb = 0; bb < 9; bb++) {
    const want = warm(r / 8, g / 8, bb / 8);
    err += Math.abs(lut[i] - want[0]) + Math.abs(lut[i + 1] - want[1]) + Math.abs(lut[i + 2] - want[2]);
    k += 3;
    i += 3;
  }
  assert.ok(err / k < 0.03, `mean error ${err / k}`);
});
