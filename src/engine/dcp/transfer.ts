/**
 * Transfer a camera-specific look from one camera to another via Adobe Standard.
 * Port of Extra Sauce's app/transfer.py and converter.prepare / write_profile (GPL-3.0).
 *
 * new profile = target camera's Adobe Standard (matrices + HueSatMap calibration)
 *               -> T (new LookTable) -> the look's tone curve
 * where T = look . lookHSM . (sourceStdHSM)^-1, sampled on an HSV grid, then refined by fitting it
 * directly against the look's own output.
 */
import { ACR3 } from "./acr3";
import { arr, readEntries, str } from "./file";
import { LOOK_DIMS, type Accuracy, type LookSource } from "./output";
export { LOOK_DIMS, writeProfile, validateProfile, type Accuracy, type LookSource } from "./output";
import {
  PP_TO_XYZ, Profile, XYZ_TO_PP, hsdApply, hsv2rgb, lab, minv, mmul, pymod, rgb2hsv, rgbTone, solve3, srgbDec, srgbEnc,
  applyM, type Dims,
} from "./pipeline";

export type Progress = (stage: "calibration" | "fit" | "check", fraction: number) => void;

/* ---------- stages, per colour, in place ---------- */

const hsvTmp = [0, 0, 0];

function stageHsm(p: Profile, x: Float64Array, o: number, out: Float64Array, oo: number): void {
  rgb2hsv(Math.max(x[o], 0), Math.max(x[o + 1], 0), Math.max(x[o + 2], 0), hsvTmp);
  hsdApply(p.hsm, p.hsmDims, hsvTmp, p.hsmSrgb);
  hsv2rgb(hsvTmp[0], Math.min(Math.max(hsvTmp[1], 0), 1), Math.max(hsvTmp[2], 0), out, oo);
}

function stageLook(p: Profile, x: Float64Array, o: number): void {
  if (!p.look) return;
  const c = (v: number) => Math.min(Math.max(v, 0), 1);
  rgb2hsv(c(x[o]), c(x[o + 1]), c(x[o + 2]), hsvTmp);
  hsdApply(p.look, p.lookDims, hsvTmp, p.lookSrgb);
  hsv2rgb(hsvTmp[0], c(hsvTmp[1]), c(hsvTmp[2]), x, o);
}

/* ---------- inverting Adobe Standard's calibration ---------- */

/** 60 steps of Newton's method from `start` towards stageHsm(std, x) = target[o..]. Returns the residual. */
function newton(std: Profile, target: Float64Array, o: number, cur: Float64Array): number {
  const eps = 1e-5;
  const fx = new Float64Array(3), fd = new Float64Array(3), probe = new Float64Array(3);
  const J = new Array(9).fill(0);
  for (let it = 0; it < 60; it++) {
    stageHsm(std, cur, 0, fx, 0);
    const r0 = fx[0] - target[o], r1 = fx[1] - target[o + 1], r2 = fx[2] - target[o + 2];
    for (let k = 0; k < 3; k++) {
      probe[0] = cur[0]; probe[1] = cur[1]; probe[2] = cur[2];
      probe[k] += eps;
      stageHsm(std, probe, 0, fd, 0);
      for (let row = 0; row < 3; row++) J[row * 3 + k] = (fd[row] - fx[row]) / eps;
    }
    J[0] += 1e-7; J[4] += 1e-7; J[8] += 1e-7;
    const step = solve3(J, [-r0, -r1, -r2]);
    for (let k = 0; k < 3; k++) cur[k] = Math.min(Math.max(cur[k] + Math.min(Math.max(step[k], -0.05), 0.05), 0), 1);
  }
  stageHsm(std, cur, 0, fx, 0);
  return Math.max(Math.abs(fx[0] - target[o]), Math.abs(fx[1] - target[o + 1]), Math.abs(fx[2] - target[o + 2]));
}

/**
 * Find x with stageHsm(std, x) = target for every grid colour (Newton's method, as Extra Sauce does).
 * Newton's method is chaotic at a few nodes, so where it fails we retry from the solutions of the
 * neighbouring nodes and keep whichever lands closest. Nodes that were solved are never changed.
 */
function invertHsm(std: Profile, target: Float64Array, dims: Dims, onTick?: (f: number) => void) {
  const [, ns, nv] = dims;
  const n = target.length / 3;
  const x = Float64Array.from(target);
  const resid = new Float64Array(n);
  const cur = new Float64Array(3);
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    cur[0] = x[o]; cur[1] = x[o + 1]; cur[2] = x[o + 2];
    resid[i] = newton(std, target, o, cur);
    x[o] = cur[0]; x[o + 1] = cur[1]; x[o + 2] = cur[2];
    if (onTick && i % 2000 === 0) onTick((0.9 * i) / n);
  }
  const nh = n / (ns * nv);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      if (resid[i] < 1e-3) continue;
      const v = i % nv, s = Math.floor(i / nv) % ns, h = Math.floor(i / (nv * ns));
      const at = (hh: number, ss: number, vv: number) => ((((hh + nh) % nh) * ns + ss) * nv + vv);
      const nbrs = [at(h + 1, s, v), at(h - 1, s, v)];
      if (s + 1 < ns) nbrs.push(at(h, s + 1, v));
      if (s > 0) nbrs.push(at(h, s - 1, v));
      if (v + 1 < nv) nbrs.push(at(h, s, v + 1));
      if (v > 0) nbrs.push(at(h, s, v - 1));
      for (const j of nbrs) {
        if (resid[j] >= 1e-3) continue;
        cur[0] = x[j * 3]; cur[1] = x[j * 3 + 1]; cur[2] = x[j * 3 + 2];
        const r = newton(std, target, i * 3, cur);
        if (r < resid[i]) {
          resid[i] = r;
          x[i * 3] = cur[0]; x[i * 3 + 1] = cur[1]; x[i * 3 + 2] = cur[2];
          if (r < 1e-3) break;
        }
      }
    }
  }
  onTick?.(1);
  return { x, resid };
}

/** numpy.linspace(0, 1, n)[i] */
const lin01 = (i: number, n: number) => (i === n - 1 ? 1 : i * (1 / (n - 1)));

/**
 * The 16 value levels of the grid, max(srgb_dec(linspace(0, 1, 16)), 1e-4), exactly as numpy computes
 * them. JavaScript's Math.pow rounds three of them differently in the last bit, and the inversion is
 * sensitive enough for that to matter at a few nodes.
 */
const VG16 = [0.0001, 0.005605391624202723, 0.01599629336550963, 0.033104766570885055, 0.05780543019106723, 0.09084171118340768, 0.13286832155381798, 0.184474994500441, 0.24620132670783548, 0.31854677812509186, 0.40197777983219574, 0.4969329950608704, 0.6038273388553378, 0.7230551289219692, 0.8549926081242337, 1.0];

/**
 * First estimate of the new LookTable on the HSV grid. Returns it as [v][h][s][3] float32,
 * plus the per-node residual of the inversion (nodes Adobe Standard can't produce).
 */
export function buildLook(look: Profile, std: Profile, dims: Dims = LOOK_DIMS, onTick?: (f: number) => void) {
  const [nh, ns, nv] = dims;
  const N = nh * ns * nv;
  // grid in (h, s, v) order
  const H = new Float64Array(N), Sg = new Float64Array(N), Vg = new Float64Array(N);
  const g = new Float64Array(N * 3);
  for (let ih = 0, i = 0; ih < nh; ih++)
    for (let is = 0; is < ns; is++)
      for (let iv = 0; iv < nv; iv++, i++) {
        H[i] = (ih * 6.0) / nh;
        Sg[i] = lin01(is, ns);
        Vg[i] = nv === 16 ? VG16[iv] : Math.max(srgbDec(lin01(iv, nv)), 1e-4);
        hsv2rgb(H[i], Sg[i], Vg[i], g, i * 3);
      }
  const { x, resid } = invertHsm(std, g, dims, onTick);
  // if the look uses different camera matrices from Adobe Standard, carry that difference too
  const m = mmul(mmul(mmul(XYZ_TO_PP, look.fm), minv(std.fm)), PP_TO_XYZ);
  const xm = applyM(x, m);
  for (let i = 0; i < xm.length; i++) xm[i] = Math.max(xm[i], 0);
  const y = new Float64Array(N * 3);
  for (let i = 0; i < N; i++) {
    stageHsm(look, xm, i * 3, y, i * 3);
    stageLook(look, y, i * 3);
  }
  const table = new Float64Array(N * 3); // (h, s, v, 3)
  const hsv = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    rgb2hsv(y[i * 3], y[i * 3 + 1], y[i * 3 + 2], hsv);
    table[i * 3] = (pymod(hsv[0] - H[i] + 3, 6) - 3) * 60.0;
    table[i * 3 + 1] = Sg[i] > 1e-6 ? hsv[1] / Math.max(Sg[i], 1e-6) : 1.0;
    table[i * 3 + 2] = srgbEnc(hsv[2]) / srgbEnc(Vg[i]);
  }
  // s=0 column: hue undefined -> copy the neighbouring sat column so the table is smooth
  for (let ih = 0; ih < nh; ih++)
    for (let iv = 0; iv < nv; iv++) {
      const a = ((ih * ns + 0) * nv + iv) * 3, b = ((ih * ns + 1) * nv + iv) * 3;
      table[a] = 0.0;
      table[a + 1] = table[b + 1];
    }
  const valid = Uint8Array.from(resid, (r) => (r < 1e-3 ? 1 : 0));
  fillUnreachable(table, valid, dims);
  // transpose to (v, h, s, 3), float32 like the original
  const out = new Float32Array(N * 3);
  for (let ih = 0; ih < nh; ih++)
    for (let is = 0; is < ns; is++)
      for (let iv = 0; iv < nv; iv++) {
        const src = ((ih * ns + is) * nv + iv) * 3, dst = ((iv * nh + ih) * ns + is) * 3;
        out[dst] = table[src]; out[dst + 1] = table[src + 1]; out[dst + 2] = table[src + 2];
      }
  return { table: out, resid };
}

/** Nodes Adobe Standard can't produce get a smooth extension of their neighbours (hue wraps). */
function fillUnreachable(table: Float64Array, valid: Uint8Array, dims: Dims, iters = 3000): void {
  const [nh, ns, nv] = dims;
  const bad: number[] = [];
  for (let i = 0; i < valid.length; i++) if (!valid[i]) bad.push(i);
  if (!bad.length) return;
  const idx = (h: number, s: number, v: number) => ((h * ns + s) * nv + v) * 3;
  const nb = bad.map((i) => {
    const v = i % nv, s = Math.floor(i / nv) % ns, h = Math.floor(i / (nv * ns));
    return [
      idx((h + 1) % nh, s, v), idx((h - 1 + nh) % nh, s, v),
      idx(h, Math.min(s + 1, ns - 1), v), idx(h, Math.max(s - 1, 0), v),
      idx(h, s, Math.min(v + 1, nv - 1)), idx(h, s, Math.max(v - 1, 0)),
    ];
  });
  const next = new Float64Array(bad.length * 3);
  for (let it = 0; it < iters; it++) {
    for (let k = 0; k < bad.length; k++) {
      const n = nb[k];
      for (let c = 0; c < 3; c++) {
        next[k * 3 + c] = (table[n[0] + c] + table[n[1] + c] + table[n[2] + c] + table[n[3] + c] + table[n[4] + c] + table[n[5] + c]) / 6;
      }
    }
    for (let k = 0; k < bad.length; k++) {
      const o = bad[k] * 3;
      table[o] = next[k * 3]; table[o + 1] = next[k * 3 + 1]; table[o + 2] = next[k * 3 + 2];
    }
  }
}

/* ---------- refining the table against the look's own output ---------- */

/** Seeded uniform doubles in [0, 1): xoshiro128** */
export function randomUniform(n: number, seed: number): Float64Array {
  let s = seed >>> 0;
  const sm = () => {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
  let a = sm(), b = sm(), c = sm(), d = sm();
  const next = () => {
    const r = Math.imul(((Math.imul(b, 5) << 7) | (Math.imul(b, 5) >>> 25)) >>> 0, 9) >>> 0;
    const t = (b << 9) >>> 0;
    c ^= a; d ^= b; b ^= c; a ^= d; c ^= t;
    d = ((d << 11) | (d >>> 21)) >>> 0;
    return r;
  };
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = ((next() >>> 5) * 67108864 + (next() >>> 6)) / 9007199254740992;
  return out;
}

function median(values: number[]): number {
  values.sort((x, y) => x - y);
  const n = values.length, m = n >> 1;
  return n % 2 ? values[m] : (values[m - 1] + values[m]) / 2;
}

/**
 * Refine the extracted table so Adobe Standard + table reproduces the look's own output.
 * Every sample asks for a hue shift / sat scale / val scale at its spot in the table; those form a
 * sparse least-squares problem in the table nodes, solved by iterative back-projection. `damp` keeps
 * nodes the samples barely reach close to the first estimate.
 */
export function fitLook(
  look: Profile, std: Profile, table: Float32Array, uniform: Float64Array,
  dims: Dims = LOOK_DIMS, iters = 80, damp = 2.0, onTick?: (f: number) => void,
): Float32Array {
  const [nh, ns, nv] = dims;
  const cam = Float64Array.from(uniform, (u) => Math.pow(u, 2.2));
  const pl = applyM(cam, mmul(XYZ_TO_PP, look.fm));
  const ps = applyM(cam, mmul(XYZ_TO_PP, std.fm));
  let sc = 1.0;
  for (let i = 0; i < pl.length; i++) sc = Math.max(sc, pl[i], ps[i]);
  for (let i = 0; i < pl.length; i++) { pl[i] /= sc; ps[i] /= sc; }
  const want = look.render(pl, false);
  const n0 = cam.length / 3;
  const base = new Float64Array(3);
  const hsv = [0, 0, 0], thsv = [0, 0, 0];
  const c01 = (v: number) => Math.min(Math.max(v, 0), 1);

  const idx: number[] = [], wts: number[] = [], req: number[] = [], imp: number[] = [];
  for (let i = 0; i < n0; i++) {
    stageHsm(std, ps, i * 3, base, 0);
    rgb2hsv(c01(base[0]), c01(base[1]), c01(base[2]), hsv);
    rgb2hsv(c01(want[i * 3]), c01(want[i * 3 + 1]), c01(want[i * 3 + 2]), thsv);
    const [h, s, v] = hsv;
    if (!(v > 1e-4)) continue;
    req.push(
      (pymod(thsv[0] - h + 3, 6) - 3) * 60.0,
      s > 1e-3 ? thsv[1] / Math.max(s, 1e-3) : 1.0,
      srgbEnc(thsv[2]) / Math.max(srgbEnc(v), 1e-6),
    );
    imp.push(s * v, s * Math.sqrt(v), 1);
    // corners and trilinear weights, matching hsdApply with sRGB value encoding
    const hs = h * (nh / 6.0), ss = s * (ns - 1), vs = srgbEnc(v) * (nv - 1);
    const h0 = Math.min(Math.max(Math.floor(hs), 0), nh - 1), h1 = (h0 + 1) % nh;
    const s0 = Math.min(Math.max(Math.floor(ss), 0), ns - 2);
    const v0 = Math.min(Math.max(Math.floor(vs), 0), nv - 2);
    const hf = hs - h0, sf = ss - s0, vf = vs - v0;
    for (const [vi, vw] of [[v0, 1 - vf], [v0 + 1, vf]])
      for (const [hi, hw] of [[h0, 1 - hf], [h1, hf]])
        for (const [si, sw] of [[s0, 1 - sf], [s0 + 1, sf]]) {
          idx.push((vi * nh + hi) * ns + si);
          wts.push(Math.max(vw * hw * sw, 0));
        }
  }
  const n = req.length / 3;
  const I = Int32Array.from(idx), W = Float64Array.from(wts), R = Float64Array.from(req), P = Float64Array.from(imp);
  const T = Float64Array.from(table);
  const nodes = T.length / 3;
  const wsum = new Float64Array(nodes * 3);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 8; c++) {
      const node = I[i * 8 + c], w = W[i * 8 + c];
      for (let k = 0; k < 3; k++) wsum[node * 3 + k] += w * P[i * 3 + k];
    }
  const lam = [0, 1, 2].map((k) => {
    const pos: number[] = [];
    for (let j = 0; j < nodes; j++) if (wsum[j * 3 + k] > 0) pos.push(wsum[j * 3 + k]);
    return damp * median(pos);
  });
  const upd = new Float64Array(nodes * 3);
  for (let it = 0; it < iters; it++) {
    upd.fill(0);
    for (let i = 0; i < n; i++) {
      let p0 = 0, p1 = 0, p2 = 0;
      for (let c = 0; c < 8; c++) {
        const o = I[i * 8 + c] * 3, w = W[i * 8 + c];
        p0 += w * T[o]; p1 += w * T[o + 1]; p2 += w * T[o + 2];
      }
      const r0 = pymod(R[i * 3] - p0 + 180, 360) - 180;
      const q0 = P[i * 3] * r0, q1 = P[i * 3 + 1] * (R[i * 3 + 1] - p1), q2 = P[i * 3 + 2] * (R[i * 3 + 2] - p2);
      for (let c = 0; c < 8; c++) {
        const o = I[i * 8 + c] * 3, w = W[i * 8 + c];
        upd[o] += w * q0; upd[o + 1] += w * q1; upd[o + 2] += w * q2;
      }
    }
    for (let j = 0; j < nodes; j++) {
      for (let k = 0; k < 3; k++) T[j * 3 + k] += upd[j * 3 + k] / (wsum[j * 3 + k] + lam[k]);
      T[j * 3 + 1] = Math.min(Math.max(T[j * 3 + 1], 0), 4);
      T[j * 3 + 2] = Math.min(Math.max(T[j * 3 + 2], 0), 4);
    }
    onTick?.((it + 1) / iters);
  }
  return Float32Array.from(T);
}

/* ---------- simulating the new profile, and checking it ---------- */

/** Render through: target Adobe Standard calibration -> new LookTable (sRGB-encoded) -> tone curve. */
export function renderTransferred(std: Profile, table: ArrayLike<number>, cx: ArrayLike<number>, cy: ArrayLike<number>, x: Float64Array, dims: Dims = LOOK_DIMS) {
  const out = new Float64Array(x.length);
  const hsv = [0, 0, 0];
  const c01 = (v: number) => Math.min(Math.max(v, 0), 1);
  for (let i = 0; i < x.length; i += 3) {
    stageHsm(std, x, i, out, i);
    rgb2hsv(c01(out[i]), c01(out[i + 1]), c01(out[i + 2]), hsv);
    hsdApply(table, dims, hsv, true);
    hsv2rgb(hsv[0], c01(hsv[1]), c01(hsv[2]), out, i);
    rgbTone(out, i, cx, cy);
  }
  return out;
}

function percentile(sorted: Float64Array, q: number): number {
  if (!sorted.length) return 0;
  const pos = (q / 100) * (sorted.length - 1);
  const lo = Math.floor(pos), hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Rebuild the look for its own camera and measure how far it lands from the original (ΔE76). */
export function selfCheck(look: Profile, std: Profile, table: ArrayLike<number>, uniform: Float64Array): Accuracy {
  const cam = Float64Array.from(uniform, (u) => Math.pow(u, 2.2));
  const pl = applyM(cam, mmul(XYZ_TO_PP, look.fm));
  const ps = applyM(cam, mmul(XYZ_TO_PP, std.fm));
  let s = 1.0;
  for (let i = 0; i < pl.length; i++) s = Math.max(s, pl[i], ps[i]);
  for (let i = 0; i < pl.length; i++) { pl[i] /= s; ps[i] /= s; }
  const want = lab(look.render(pl));
  const got = lab(renderTransferred(std, table, look.cx, look.cy, ps));
  const n = want.length / 3;
  const de = new Float64Array(n);
  const band: number[][] = [[], [], []];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(got[i * 3] - want[i * 3], got[i * 3 + 1] - want[i * 3 + 1], got[i * 3 + 2] - want[i * 3 + 2]);
    de[i] = d;
    sum += d;
    const L = want[i * 3];
    band[L < 35 ? 0 : L < 70 ? 1 : 2].push(d);
  }
  const sorted = Float64Array.from(de).sort();
  return {
    mean: sum / n,
    p95: percentile(sorted, 95),
    bands: band.map((b) => {
      const s2 = Float64Array.from(b).sort();
      return { mean: b.length ? b.reduce((x, y) => x + y, 0) / b.length : 0, p95: percentile(s2, 95) };
    }),
  };
}

/* ---------- the whole analysis, and writing the result ---------- */

export interface Samples {
  fit: Float64Array; // 200,000 x 3 uniform
  check: Float64Array; // 40,000 x 3 uniform
}

export function defaultSamples(): Samples {
  return { fit: randomUniform(200000 * 3, 11), check: randomUniform(40000 * 3, 7) };
}

export class ConversionError extends Error {}

/** Analyse one look profile against Adobe Standard for the camera it was made for. */
export function prepare(lookBytes: Uint8Array, stdBytes: Uint8Array, samples: Samples = defaultSamples(), onProgress?: Progress): LookSource {
  const look = new Profile(lookBytes);
  const name = str(look.info.ProfileName), camera = str(look.info.UniqueCameraModel);
  if (!name || !camera) throw new ConversionError("Not a camera profile: there's no profile name or camera model inside.");
  const std = new Profile(stdBytes);
  const { table: first, resid } = buildLook(look, std, LOOK_DIMS, (f) => onProgress?.("calibration", f));
  onProgress?.("calibration", 1);
  const table = fitLook(look, std, first, samples.fit, LOOK_DIMS, 80, 2.0, (f) => onProgress?.("fit", f));
  let tone = arr(look.info.ProfileToneCurve);
  if (!tone) {
    // profile relies on Adobe's default curve: write it out explicitly
    tone = new Float64Array(ACR3.length * 2);
    for (let i = 0; i < ACR3.length; i++) {
      tone[i * 2] = i === ACR3.length - 1 ? 1 : i * (1 / (ACR3.length - 1));
      tone[i * 2 + 1] = ACR3[i];
    }
  }
  onProgress?.("check", 0);
  const accuracy = selfCheck(look, std, table, samples.check);
  onProgress?.("check", 1);
  let bad = 0;
  for (const r of resid) if (r >= 1e-3) bad++;
  const beo = readEntries(lookBytes).get(51109);
  return { name, camera, table, tone, accuracy, filledPct: (100 * bad) / resid.length, exposureOffset: beo };
}

