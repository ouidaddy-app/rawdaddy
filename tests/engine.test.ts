/**
 * Engine regression tests. Run with `npm test`.
 * Everything is synthetic: a known look is applied to the chart, the result is distorted the ways
 * real exports are (framed, cropped into the border, stretched), and the engine must read the look back.
 * Parity with Extra Sauce's Python was checked separately.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BORDER, ChartError, LEVELS, SIZE, applyLut, blendLut, makeChart, parseCube, readExport, resample, writeCube,
} from "../src/engine/lut.ts";
import { demoFilmLut } from "../src/engine/demo.ts";

type Img = { px: Uint8ClampedArray; w: number; h: number };

const LOOK = demoFilmLut(LEVELS);
function edited(): Img {
  const px = makeChart();
  applyLut(px, LOOK, LEVELS);
  return { px, w: SIZE, h: SIZE };
}
/** what the chart's patches should read back as: each patch colour run through the same look, in 8-bit */
const expected = (() => {
  const chart = makeChart();
  const out = new Float64Array(LEVELS ** 3 * 3);
  for (let i = 0; i < LEVELS ** 3; i++) {
    const row = Math.floor(i / 125), col = i % 125;
    const o = ((BORDER + row * 12 + 6) * SIZE + BORDER + col * 12 + 6) * 4;
    const px = Uint8ClampedArray.from(chart.slice(o, o + 4));
    applyLut(px, LOOK, LEVELS);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = px[c] / 255;
  }
  return out;
})();

function maxDiff(a: ArrayLike<number>, b: ArrayLike<number>) {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m * 255;
}

/** nearest-neighbour resize, then place on a canvas of (cw, ch) at (ox, oy) filled with `bg` */
function place(src: Img, nw: number, nh: number, cw: number, ch: number, ox: number, oy: number, bg = 250): Img {
  const px = new Uint8ClampedArray(cw * ch * 4).fill(bg);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(src.h - 1, Math.floor(((y + 0.5) * src.h) / nh));
    const ty = y + oy;
    if (ty < 0 || ty >= ch) continue;
    for (let x = 0; x < nw; x++) {
      const tx = x + ox;
      if (tx < 0 || tx >= cw) continue;
      const sx = Math.min(src.w - 1, Math.floor(((x + 0.5) * src.w) / nw));
      const s = (sy * src.w + sx) * 4, t = (ty * cw + tx) * 4;
      px[t] = src.px[s]; px[t + 1] = src.px[s + 1]; px[t + 2] = src.px[s + 2]; px[t + 3] = 255;
    }
  }
  return { px, w: cw, h: ch };
}

test("blank chart: right size, grey border, red slowest", () => {
  const px = makeChart();
  assert.equal(px.length, SIZE * SIZE * 4);
  assert.deepEqual([...px.slice(0, 3)], [128, 128, 128]);
  const at = (x: number, y: number) => [...px.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3)];
  assert.deepEqual(at(BORDER + 6, BORDER + 6), [0, 0, 0]);
  assert.deepEqual(at(BORDER + 12 + 6, BORDER + 6), [0, 0, 11]); // blue changes fastest
  assert.deepEqual(at(SIZE - BORDER - 6, SIZE - BORDER - 6), [255, 255, 255]);
});

test("whole chart reads back exactly", () => {
  const { px, w, h } = edited();
  const r = readExport(px, w, h);
  assert.equal(r.placement, "whole");
  assert.equal(r.warnings.length, 0);
  assert.ok(maxDiff(r.lut, expected) < 1e-6);
});

test("unedited chart is flagged", () => {
  const r = readExport(makeChart(), SIZE, SIZE);
  assert.ok(r.warnings.some((w) => w.includes("identical to the blank chart")));
});

test("chart inside a frame is found", () => {
  const src = edited();
  const img = place(src, 1400, 1400, 1548, 1935, 74, 267);
  const r = readExport(img.px, img.w, img.h);
  assert.equal(r.placement, "found");
  assert.ok(maxDiff(r.lut, expected) < 1e-6, "LUT should match the unframed chart");
  assert.ok(r.notes.some((n) => n.includes("inside a larger image")));
});

test("chart cropped into its grey border is found", () => {
  const src = edited();
  const img = place(src, SIZE, SIZE, SIZE - 20, SIZE - 20, -10, -10);
  const r = readExport(img.px, img.w, img.h);
  assert.equal(r.placement, "found");
  assert.ok(maxDiff(r.lut, expected) < 1e-6);
});

test("stretched export is corrected", () => {
  const src = edited();
  const img = place(src, SIZE, 1470, SIZE, 1470, 0, 0);
  const r = readExport(img.px, img.w, img.h);
  assert.equal(r.placement, "found");
  assert.ok(maxDiff(r.lut, expected) < 1e-6);
});

test("smaller export is scaled", () => {
  const src = edited();
  const img = place(src, 1100, 1100, 1100, 1100, 0, 0);
  const r = readExport(img.px, img.w, img.h);
  assert.ok(maxDiff(r.lut, expected) < 1e-6);
});

test("crop through the patches is rejected", () => {
  const src = edited();
  const img = place(src, SIZE, SIZE, SIZE, 1238, 0, -155);
  assert.throws(() => readExport(img.px, img.w, img.h), ChartError);
});

test(".cube round trip, strength and resampling", () => {
  const n = 9;
  const id = new Float64Array(n ** 3 * 3);
  for (let r = 0; r < n; r++) for (let g = 0; g < n; g++) for (let b = 0; b < n; b++) {
    const o = ((r * n + g) * n + b) * 3;
    id[o] = r / (n - 1); id[o + 1] = g / (n - 1); id[o + 2] = b / (n - 1);
  }
  const cube = writeCube(id, n, "test");
  assert.match(cube, /^TITLE "test"\nLUT_3D_SIZE 9\n/);
  const back = parseCube(cube);
  assert.equal(back.n, n);
  assert.ok(maxDiff(back.lut, id) < 1e-3);
  assert.ok(maxDiff(resample(id, n, 33), resample(id, n, 33)) === 0);
  // Extra Sauce's Catmull-Rom clamps its end points, so an identity LUT drifts up to 2/255 at the very ends.
  // Kept on purpose for parity with the original.
  const up = resample(id, n, 17);
  const id17 = blendLut(up, 17, 0);
  assert.ok(maxDiff(up, id17) < 2.5, "resampling an identity LUT stays within 2/255 of identity");
  const half = blendLut(LOOK, LEVELS, 0.5);
  const full = blendLut(LOOK, LEVELS, 1);
  assert.ok(maxDiff(full, LOOK) < 1e-6);
  assert.ok(maxDiff(half, LOOK) > 1);
});
