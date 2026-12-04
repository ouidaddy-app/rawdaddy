import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { base85, md5, readRgbTable, rgbTableBlock, unbase85, writeLookProfile } from "../src/engine/xmp";
import { haldPixels, write3dl } from "../src/engine/formats";
import { recipeFromLut } from "../src/engine/recipe";

const lutOf = (n: number, f: (r: number, g: number, b: number) => number[]) => {
  const out = new Float64Array(n ** 3 * 3);
  for (let r = 0; r < n; r++) for (let g = 0; g < n; g++) for (let b = 0; b < n; b++) {
    const o = ((r * n + g) * n + b) * 3, c = f(r / (n - 1), g / (n - 1), b / (n - 1));
    out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2];
  }
  return out;
};
const identity = (n: number) => lutOf(n, (r, g, b) => [r, g, b]);

test("md5 matches node's", () => {
  for (const s of ["", "abc", "x".repeat(1000)]) {
    const b = new TextEncoder().encode(s);
    assert.equal(md5(b), createHash("md5").update(b).digest("hex").toUpperCase());
  }
});

test("Adobe base85 round-trips any length", () => {
  for (const len of [0, 1, 2, 3, 4, 5, 9, 257]) {
    const b = Uint8Array.from({ length: len }, (_, i) => (i * 37 + 11) & 255);
    assert.deepEqual(unbase85(base85(b)), b);
  }
});

test("a Lightroom look profile holds the LUT it was made from", () => {
  const n = 17;
  const lut = lutOf(n, (r, g, b) => [Math.min(1, r * 1.1), g * 0.9, b ** 1.2]);
  const xmp = writeLookProfile(lut, n, "Test look");
  assert.match(xmp, /crs:PresetType="Look"/);
  assert.match(xmp, /<rdf:li xml:lang="x-default">Test look<\/rdf:li>/);
  const back = readRgbTable(xmp);
  assert.equal(back.n, n);
  let max = 0;
  for (let i = 0; i < lut.length; i++) max = Math.max(max, Math.abs(back.lut[i] - lut[i]));
  assert.ok(max < 1 / 65535 + 1e-9, `max error ${max}`);
  assert.equal(md5(rgbTableBlock(lut, n)), /crs:RGBTable="([0-9A-F]{32})"/.exec(xmp)![1]);
});

test("65-point LUTs are resampled to Lightroom's 32", () => {
  assert.equal(readRgbTable(writeLookProfile(identity(65), 65, "Big")).n, 32);
});

test(".3dl: input steps first, then 12-bit values, blue fastest", () => {
  const lines = write3dl(identity(3), 3).trim().split("\n");
  assert.equal(lines[0].trim(), "0 512 1023");
  assert.equal(lines[1].trim(), "0 0 0");
  assert.equal(lines[2].trim(), "0 0 2048");
  assert.equal(lines.at(-1)!.trim(), "4095 4095 4095");
});

test("HALD level 8 identity is the standard identity image", () => {
  const { rgba, size } = haldPixels(identity(33), 33, 8);
  assert.equal(size, 512);
  const px = (i: number) => [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]];
  assert.deepEqual(px(0), [0, 0, 0]);
  assert.deepEqual(px(63), [255, 0, 0]); // red runs fastest
  assert.deepEqual(px(64 * 63), [0, 255, 0]);
  assert.deepEqual(px(512 * 512 - 1), [255, 255, 255]);
});

test("Fujifilm recipe reads the obvious looks", () => {
  const n = 17;
  const neutral = recipeFromLut(identity(n), n);
  assert.equal(neutral.sim, "Provia");
  assert.deepEqual([neutral.wbRed, neutral.wbBlue, neutral.highlight, neutral.shadow, neutral.color], [0, 0, 0, 0, 0]);

  const mono = recipeFromLut(lutOf(n, (r, g, b) => { const y = 0.3 * r + 0.59 * g + 0.11 * b; return [y * 1.04, y, y * 0.92]; }), n);
  assert.equal(mono.sim, "Acros");
  assert.equal(mono.toned, "warm");

  const vivid = recipeFromLut(lutOf(n, (r, g, b) => { const y = (r + g + b) / 3; return [r, g, b].map((c) => Math.min(1, Math.max(0, y + (c - y) * 1.5))); }), n);
  assert.equal(vivid.sim, "Velvia");
  assert.ok(vivid.color > 0);

  const faded = recipeFromLut(lutOf(n, (r, g, b) => [r, g, b].map((c) => 0.08 + c * 0.9)), n);
  assert.ok(faded.fadedBlacks);
});
