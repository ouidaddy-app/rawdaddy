import { test } from "node:test";
import assert from "node:assert/strict";
import { applyColor, applyRanges, brushRadius, maskWeights, newMask, normalizeMasks, oklab8, type Mask } from "../src/edit/masks";

const FULL = { x: 0, y: 0, w: 1, h: 1 };
const at = (w: Float32Array, width: number, x: number, y: number) => w[y * width + x];

test("brush: a stroke paints where it passes, softly at its edge", () => {
  const m = { ...newMask("brush", "b"), strokes: [{ mode: "add" as const, r: 0.1, feather: 50, pts: [0.2, 0.5, 0.8, 0.5] }] } as Mask;
  const w = maskWeights(m, 100, 100, FULL, 1);
  assert.equal(at(w, 100, 50, 50), 1);
  assert.equal(at(w, 100, 50, 10), 0);
  const edge = at(w, 100, 50, 58);
  assert.ok(edge > 0 && edge < 1, `edge ${edge}`);
  // nothing painted: a brush mask starts empty, a colour mask starts full
  assert.equal(maskWeights(newMask("brush", "b"), 10, 10, FULL, 1)[55], 0);
  assert.equal(maskWeights(newMask("range", "c"), 10, 10, FULL, 1)[55], 1);
});

test("brush: erasing takes paint back, also from a gradient, in order", () => {
  const grad = newMask("radial", "r");
  const erased = { ...grad, feather: 0, strokes: [{ mode: "erase" as const, r: 0.08, feather: 0, pts: [0.5, 0.5] }] } as Mask;
  const w = maskWeights(erased, 100, 100, FULL, 1);
  assert.equal(at(w, 100, 50, 50), 0);
  assert.equal(at(w, 100, 50, 30), 1); // still inside the circle, away from the eraser
  const repainted = { ...erased, strokes: [...erased.strokes, { mode: "add" as const, r: 0.03, feather: 0, pts: [0.5, 0.5] }] } as Mask;
  assert.equal(at(maskWeights(repainted, 100, 100, FULL, 1), 100, 50, 50), 1);
});

test("brush: strokes stay on the photo when the crop changes", () => {
  const m = { ...newMask("brush", "b"), strokes: [{ mode: "add" as const, r: 0.05, feather: 0, pts: [0.3, 0.3] }] } as Mask;
  const full = maskWeights(m, 100, 100, FULL, 1);
  const half = maskWeights(m, 50, 50, { x: 0, y: 0, w: 0.5, h: 0.5 }, 1);
  assert.equal(at(full, 100, 30, 30), 1);
  assert.equal(at(half, 50, 30, 30), 1); // same frame point, same pixel scale
  assert.equal(at(half, 50, 30, 40), 0);
});

test("colour range keeps colours close to the pick", () => {
  const src = new Uint8ClampedArray([200, 40, 40, 255, 40, 80, 200, 255, 190, 50, 45, 255]);
  const [L, a, b] = oklab8(200, 40, 40);
  const w = new Float32Array([1, 1, 1]);
  applyColor(w, src, { L, a, b, tol: 30 });
  assert.equal(w[0], 1);
  assert.equal(w[1], 0);
  assert.ok(w[2] > 0.5, `near red ${w[2]}`);
  const m = { ...newMask("range", "c"), color: { L, a, b, tol: 30 }, range: { lo: 0, hi: 100 } } as Mask;
  const w2 = maskWeights(m, 3, 1, FULL, 3);
  applyRanges(w2, src, m);
  assert.equal(w2[1], 0);
});

test("brush and colour data are validated", () => {
  const ms = normalizeMasks([{ kind: "brush", strokes: [{ mode: "erase", r: 9, pts: [0.1, 0.2, 0.3] }, { pts: [] }, "x"], color: { L: 2, a: 0.1, b: "x", tol: 500 } }, { kind: "range" }]);
  assert.equal(ms.length, 2);
  assert.equal(ms[0].strokes.length, 1);
  assert.equal(ms[0].strokes[0].mode, "erase");
  assert.equal(ms[0].strokes[0].r, 0.5);
  assert.deepEqual(ms[0].strokes[0].pts, [0.1, 0.2]);
  assert.deepEqual(ms[0].color, { L: 1, a: 0.1, b: 0, tol: 100 });
  assert.deepEqual(ms[1].strokes, []);
  assert.equal(ms[1].color, null);
  assert.ok(brushRadius(1) < brushRadius(50) && brushRadius(100) <= 0.23);
});
