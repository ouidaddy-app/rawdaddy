import { test } from "node:test";
import assert from "node:assert/strict";
import { findSource, healBuffer, normalizeSpots, pullPush, spotBox, spotReach, toPx, type Spot } from "../src/edit/spots";
import { migrate, emptyEdit } from "../src/edit/model";

// a sky-like gradient with fine texture, and a dark dust spot at (100, 60)
function picture(w = 220, h = 140) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, tex = ((x * 7 + y * 13) % 5) - 2;
      px[i] = 90 + x * 0.3 + tex;
      px[i + 1] = 140 + y * 0.4 + tex;
      px[i + 2] = 200 - y * 0.2 + tex;
      px[i + 3] = 255;
      const d = Math.hypot(x - 100, y - 60);
      if (d < 7) for (let c = 0; c < 3; c++) px[i + c] *= 0.45;
    }
  return { px, w, h };
}
const clean = (x: number, y: number) => [90 + x * 0.3, 140 + y * 0.4, 200 - y * 0.2];

test("heal: the dust is gone and the spot matches its surroundings", () => {
  const { px, w, h } = picture();
  const spot = { mode: "heal" as const, pts: [100, 60], R: 10, feather: 40, opacity: 100, ox: 40, oy: 25 };
  healBuffer(px, w, h, spot);
  let worst = 0;
  for (let y = 52; y <= 68; y++)
    for (let x = 92; x <= 108; x++) {
      const i = (y * w + x) * 4, e = clean(x, y);
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(px[i + c] - e[c]));
    }
  // texture is ±2; the gradient is matched although the source sits lower and to the right
  assert.ok(worst <= 6, `worst ${worst}`);
  // outside the spot nothing changed
  const far = (5 * w + 5) * 4;
  assert.equal(px[far], Math.round(90 + 5 * 0.3 + (((5 * 7 + 5 * 13) % 5) - 2)));
});

test("clone: copies the source as it is (so the gradient shows)", () => {
  const { px, w, h } = picture();
  healBuffer(px, w, h, { mode: "clone", pts: [100, 60], R: 10, feather: 0, opacity: 100, ox: 0, oy: 40 });
  const i = (60 * w + 100) * 4;
  // green follows the source row (y = 100), not the spot's row
  assert.ok(Math.abs(px[i + 1] - (140 + 100 * 0.4)) <= 3, `${px[i + 1]}`);
});

test("pull-push fills holes smoothly from what is known", () => {
  const w = 32, h = 32, v = new Float32Array(w * h), k = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const known = Math.hypot(x - 16, y - 16) > 10;
      k[y * w + x] = known ? 1 : 0;
      if (known) v[y * w + x] = x * 2;
    }
  pullPush(v, k, w, h, 1);
  // the centre lands between the known values around it
  assert.ok(v[16 * w + 16] > 20 && v[16 * w + 16] < 44, `${v[16 * w + 16]}`);
});

test("source search picks a matching place, not the far-off different one", () => {
  // left half grey 100, right half grey 200; a spot on the left near the middle
  const w = 200, h = 120, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, g = x < 100 ? 100 : 200;
      px[i] = px[i + 1] = px[i + 2] = g;
      px[i + 3] = 255;
    }
  const { ox } = findSource(px, w, h, [70, 60], 8);
  assert.ok(70 + ox + 8 < 100, `source x ${70 + ox}`);
});

test("spots: normalised, kept by migrate, and their reach covers sources", () => {
  const s = normalizeSpots([{ pts: [0.5, 0.5, 0.6], r: 2, mode: "x" }, null, { pts: [] }]);
  assert.equal(s.length, 1);
  assert.equal(s[0].pts.length, 2);
  assert.equal(s[0].r, 0.25);
  assert.equal(s[0].mode, "heal");
  const e = migrate({ ...emptyEdit(), spots: s });
  assert.equal(e.spots?.length, 1);
  assert.equal(migrate(emptyEdit()).spots, undefined);
  const spot: Spot = { id: "a", mode: "heal", pts: [0.5, 0.5], r: 0.01, feather: 40, opacity: 100, dx: 0.1, dy: 0 };
  const p = toPx(spot, 1000, 800);
  const b = spotBox(p);
  assert.ok(b.x < 500 - 8 && b.x + b.w > 600 + 8);
  const reach = spotReach([spot], 1000, 800, { x: 480, y: 380, w: 40, h: 40 });
  assert.ok(reach.x + reach.w >= 600 + 8);
});
