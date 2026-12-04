import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMotion, motionReach } from "../src/edit/motion";
import { NO_MOTION, normalize, type Motion } from "../src/edit/model";

const W = 200, H = 120;
function dots(points: [number, number][], bg = 0) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = bg;
    px[i * 4 + 3] = 255;
  }
  for (const [x, y] of points) for (let c = 0; c < 3; c++) px[(y * W + x) * 4 + c] = 255;
  return px;
}
const at = (px: Uint8ClampedArray, x: number, y: number) => px[(y * W + x) * 4];
const motion = (m: Partial<Motion>): Motion => ({ ...NO_MOTION, amount: 50, ...m });

test("pan: a dot becomes an even streak along the direction, centred", () => {
  const px = dots([[100, 60]]);
  applyMotion(px, W, H, motion({ kind: "pan", angle: 0 }), null);
  // 50 % of 12 % of 120 px ≈ 7.2 px long; light is spread in linear light, so its total stays
  const lin = (v: number) => ((v / 255 + 0.055) / 1.055) ** 2.4;
  let row = 0;
  for (let x = 0; x < W; x++) row += at(px, x, 60) ? lin(at(px, x, 60)) * 255 : 0;
  assert.ok(at(px, 97, 60) > 0 && at(px, 103, 60) > 0, "both sides");
  assert.ok(at(px, 100, 63) === 0 && at(px, 100, 57) === 0, "no vertical spread");
  assert.ok(Math.abs(row - 255) < 30, `brightness kept ${row}`);
});

test("pan with a trail: the streak is behind the movement and fades", () => {
  const px = dots([[100, 60]]);
  applyMotion(px, W, H, motion({ kind: "pan", angle: 0, amount: 100, trail: 100 }), null);
  // moving right: the trail is to the left
  assert.ok(at(px, 104, 60) === 0, "nothing ahead");
  assert.ok(at(px, 97, 60) > at(px, 90, 60) && at(px, 90, 60) > 0, `fades ${at(px, 97, 60)} ${at(px, 90, 60)}`);
});

test("zoom: streaks point at the centre; the centre stays sharp", () => {
  const px = dots([[160, 60], [100, 60]]);
  applyMotion(px, W, H, motion({ kind: "zoom", x: 0.5, y: 0.5 }), null);
  assert.ok(at(px, 100, 60) > 200, "centre sharp");
  assert.ok(at(px, 160, 60) < 200 && (at(px, 157, 60) > 0 || at(px, 163, 60) > 0), "off-centre dot streaked");
  assert.equal(at(px, 160, 64), 0, "along the radius only");
});

test("spin: streaks run around the centre", () => {
  const px = dots([[160, 60]]);
  applyMotion(px, W, H, motion({ kind: "spin" }), null);
  let above = 0;
  for (let y = 40; y < 60; y++) above += at(px, 160, y) + at(px, 159, y) + at(px, 161, y);
  assert.ok(above > 0, "spread up and down, around the centre");
  assert.equal(at(px, 150, 60), 0, "not along the radius");
});

test("masked: a sharp subject doesn't smear into the blurred background", () => {
  // a bright subject block on a dark background; the mask (weights) covers the background only
  const px = dots([]), weights = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const subject = x >= 80 && x < 120 && y >= 40 && y < 80;
      if (subject) for (let c = 0; c < 3; c++) px[(y * W + x) * 4 + c] = 250;
      weights[y * W + x] = subject ? 0 : 1;
    }
  const plain = px.slice();
  applyMotion(px, W, H, motion({ kind: "pan", amount: 100 }), weights);
  applyMotion(plain, W, H, motion({ kind: "pan", amount: 100 }), null);
  assert.equal(at(px, 100, 60), 250, "subject untouched");
  assert.ok(at(px, 76, 60) < 5, `no halo beside it: ${at(px, 76, 60)}`);
  assert.ok(at(plain, 76, 60) > 40, "unmasked, it would smear");
});

test("a window with its margin matches the whole picture", () => {
  const big = dots([[60, 30], [140, 90], [100, 60], [30, 100]], 20);
  for (let i = 0; i < W * H; i++) big[i * 4 + 1] = (i * 7) % 255;
  const whole = big.slice();
  const m = motion({ kind: "spin", x: 0.4, y: 0.6, amount: 60 });
  applyMotion(whole, W, H, m, null);
  const win = { x: 90, y: 40, w: 50, h: 40 };
  const r = motionReach(m, W, H, win) + 2;
  const x0 = Math.max(0, win.x - r), y0 = Math.max(0, win.y - r), x1 = Math.min(W, win.x + win.w + r), y1 = Math.min(H, win.y + win.h + r);
  const pw = x1 - x0, ph = y1 - y0, part = new Uint8ClampedArray(pw * ph * 4);
  for (let y = 0; y < ph; y++) part.set(big.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x1) * 4), y * pw * 4);
  applyMotion(part, pw, ph, m, null, { ox: x0, oy: y0, fullW: W, fullH: H });
  let worst = 0;
  for (let y = win.y; y < win.y + win.h; y++)
    for (let x = win.x; x < win.x + win.w; x++) for (let c = 0; c < 3; c++) { const d = Math.abs(part[((y - y0) * pw + x - x0) * 4 + c] - whole[(y * W + x) * 4 + c]); worst = Math.max(worst, d); }
  assert.ok(worst <= 2, `worst ${worst}`);
});

test("motion is normalised and off by default", () => {
  assert.equal(normalize({}).motion.amount, 0);
  const m = normalize({ motion: { kind: "spin", amount: 300, angle: 400, mask: 5, outside: false } }).motion;
  assert.deepEqual([m.kind, m.amount, m.angle, m.mask, m.outside], ["spin", 100, 180, "", false]);
});

test("paste: motion blur follows its mask to the new photo, or stays as it was", async () => {
  const { pasteInto } = await import("../src/edit/paste");
  const { emptyEdit } = await import("../src/edit/model");
  const { newMask } = await import("../src/edit/masks");
  const mk = newMask("brush", "Subject");
  const clip = emptyEdit();
  clip.masks = [mk];
  clip.params = { ...clip.params, motion: { ...NO_MOTION, amount: 40, mask: mk.id } };
  const target = emptyEdit();
  const withMasks = pasteInto(target, clip, { geometry: false, masks: true });
  assert.equal(withMasks.params.motion.mask, withMasks.masks[0].id);
  assert.notEqual(withMasks.masks[0].id, mk.id);
  const without = pasteInto(target, clip, { geometry: false, masks: false });
  assert.equal(without.params.motion.amount, 0);
});
