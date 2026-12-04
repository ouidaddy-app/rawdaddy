import { test } from "node:test";
import assert from "node:assert/strict";
import { denoise, measureNoise } from "../src/raw/denoise";

// a reproducible noisy photo: smooth gradient + a hard edge, with photon-like noise
function rand(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
function gauss(r: () => number) {
  return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
}
function scene(w: number, h: number, noise: number, seed = 1) {
  const r = rand(seed), clean = new Float64Array(w * h * 3), lin = new Uint16Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const base = (x < w / 2 ? 0.05 : 0.4) + 0.1 * (y / h);
      for (let c = 0; c < 3; c++) {
        const v = base * [1, 0.9, 0.7][c], i = (y * w + x) * 3 + c;
        clean[i] = v;
        lin[i] = Math.max(0, Math.min(65535, Math.round((v + gauss(r) * noise * Math.sqrt(v)) * 65535)));
      }
    }
  return { clean, lin };
}
const rms = (a: Uint16Array, clean: Float64Array, w: number, h: number, x0: number, x1: number) => {
  let s = 0, n = 0, bias = 0;
  for (let y = 70; y < h - 70; y++)
    for (let x = x0; x < x1; x++)
      for (let c = 0; c < 3; c++) {
        const i = (y * w + x) * 3 + c, d = a[i] / 65535 - clean[i];
        s += d * d;
        bias += d;
        n++;
      }
  return { rms: Math.sqrt(s / n), bias: bias / n };
};

test("noise reduction: removes most of the noise, keeps brightness and the edge", () => {
  const w = 320, h = 240, { clean, lin } = scene(w, h, 0.06);
  const before = rms(lin, clean, w, h, 20, 140), beforeBright = rms(lin, clean, w, h, 180, 300);
  const out = denoise(lin, w, h, { noise: 60, colorNoise: 50 }, 1);
  const after = rms(out, clean, w, h, 20, 140), afterBright = rms(out, clean, w, h, 180, 300);
  if (process.env.SHOW) console.log(before, after, beforeBright, afterBright);
  assert.ok(after.rms < before.rms * 0.55, `dark ${before.rms} → ${after.rms}`);
  assert.ok(afterBright.rms < beforeBright.rms * 0.55, `bright ${beforeBright.rms} → ${afterBright.rms}`);
  // brightness: no shift in the shadows (squaring a smoothed square root would darken them)
  assert.ok(Math.abs(after.bias) < 0.0004, `dark bias ${after.bias}`);
  // the edge: the step from dark to bright is still within 3 pixels
  const row = 120, at = (x: number) => out[(row * w + x) * 3 + 1] / 65535;
  assert.ok(at(w / 2 + 3) - at(w / 2 - 4) > 0.8 * (0.36 - 0.045), "edge kept");
});

test("noise reduction: off is a no-op, and a piece matches the whole", () => {
  const w = 600, h = 400, { lin } = scene(w, h, 0.05, 7);
  assert.equal(denoise(lin, w, h, { noise: 0, colorNoise: 0 }, 1), lin);
  const nr = { noise: 40, colorNoise: 30 };
  const lv = measureNoise(lin, w, h, 1);
  const whole = denoise(lin, w, h, nr, 1, lv);
  // a piece starting at an even offset, with a 64 px margin around the area compared
  const px = 100, py = 80, pw = 360, ph = 240;
  const piece = new Uint16Array(pw * ph * 3);
  for (let y = 0; y < ph; y++) piece.set(lin.subarray(((py + y) * w + px) * 3, ((py + y) * w + px + pw) * 3), y * pw * 3);
  const part = denoise(piece, pw, ph, nr, 1, lv);
  let worst = 0;
  for (let y = 64; y < ph - 64; y++)
    for (let x = 64; x < pw - 64; x++)
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(part[(y * pw + x) * 3 + c] - whole[((py + y) * w + px + x) * 3 + c]));
  // the same up to the brightness correction, measured on each one (under 0.02 % of white)
  assert.ok(worst <= 12, `worst ${worst}`);
});

test("noise reduction: the measurement follows the noise", () => {
  const w = 512, h = 512;
  const lo = measureNoise(scene(w, h, 0.01, 3).lin, w, h, 1), hi = measureNoise(scene(w, h, 0.05, 3).lin, w, h, 1);
  assert.ok(hi.y[0] > lo.y[0] * 3, `${lo.y[0]} ${hi.y[0]}`);
  assert.ok(hi.c[0] > lo.c[0] * 3, `${lo.c[0]} ${hi.c[0]}`);
});
