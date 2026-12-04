/**
 * Phone preset -> 3D LUT engine.
 *
 * A TypeScript port of Extra Sauce's app/chart.py (https://github.com/wrkxflw/extra-sauce, GPL-3.0).
 * The chart holds every combination of 25 levels of R, G and B as 12 px patches inside a mid-grey
 * border. Run it through a preset, and each patch's new colour is one entry of the LUT. The border
 * shows whether the preset also does something spatial (vignette, grain), which a LUT can't hold.
 *
 * Pure functions only: no DOM, so it runs in a Web Worker and in Node tests alike.
 */

export const LEVELS = 25;
export const PATCH = 12;
export const BORDER = 24;
export const SIDE = 125; // 25^3 = 125 x 125 patches
export const SIZE = SIDE * PATCH + 2 * BORDER; // 1548 px square
export const BORDER_GREY = 128;
export const DEFAULT_CUBE_SIZE = 33;

/** Python's round(): halves go to the nearest even integer. */
function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** The blank chart as RGBA pixels, SIZE x SIZE. Red changes slowest across the grid. */
export function makeChart(): Uint8ClampedArray {
  const lv = Array.from({ length: LEVELS }, (_, i) => roundHalfEven((i * 255) / (LEVELS - 1)));
  const px = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let i = 0; i < px.length; i += 4) {
    px[i] = px[i + 1] = px[i + 2] = BORDER_GREY;
    px[i + 3] = 255;
  }
  for (let idx = 0; idx < LEVELS ** 3; idx++) {
    const r = lv[Math.floor(idx / (LEVELS * LEVELS))];
    const g = lv[Math.floor(idx / LEVELS) % LEVELS];
    const b = lv[idx % LEVELS];
    const row = Math.floor(idx / SIDE);
    const col = idx % SIDE;
    const y0 = BORDER + row * PATCH;
    const x0 = BORDER + col * PATCH;
    for (let y = y0; y < y0 + PATCH; y++) {
      for (let x = x0; x < x0 + PATCH; x++) {
        const o = (y * SIZE + x) * 4;
        px[o] = r;
        px[o + 1] = g;
        px[o + 2] = b;
      }
    }
  }
  return px;
}

/** Where the chart sits in an image: its outer top-left corner, and image pixels per chart pixel on each axis. */
export interface ChartGeometry {
  x: number;
  y: number;
  sx: number;
  sy: number;
}

export interface ChartReading {
  /** LEVELS^3 * 3 floats 0-1, laid out [r][g][b][channel] (red slowest). */
  lut: Float64Array;
  warnings: string[];
  notes: string[];
  geometry: ChartGeometry;
  /** "whole": the image is the chart, as Extra Sauce assumes. "found": the chart was located inside it. */
  placement: "whole" | "found";
  /** Diagnostics shown in the UI. */
  stats: { borderSpread: number; borderNoise: number; patchNoise: number; meanShift: number; scale: number };
}

export class ChartError extends Error {}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const n = values.length;
  const m = n >> 1;
  return n % 2 ? values[m] : (values[m - 1] + values[m]) / 2;
}

/* ---------------- finding the chart ---------------- */

/**
 * Edge profiles. col[x] measures the edge between pixel columns x-1 and x across the whole image
 * (row[y] likewise between rows). Differences are summed with their sign and the absolute value
 * taken afterwards, so grain and JPEG noise cancel out while patch boundaries, which run the full
 * height of the chart in a consistent direction, add up.
 */
function edgeProfiles(rgba: ArrayLike<number>, w: number, h: number) {
  const ys = Math.max(1, Math.floor(h / 1600));
  const xs = Math.max(1, Math.floor(w / 1600));
  const ax = new Float64Array(w * 3);
  const ay = new Float64Array(h * 3);
  let nRows = 0;
  for (let y = 0; y < h; y += ys, nRows++) {
    const base = y * w * 4;
    for (let x = 1; x < w; x++) {
      const p = base + x * 4;
      const a = x * 3;
      ax[a] += rgba[p] - rgba[p - 4];
      ax[a + 1] += rgba[p + 1] - rgba[p - 3];
      ax[a + 2] += rgba[p + 2] - rgba[p - 2];
    }
  }
  let nCols = 0;
  for (let x = 0; x < w; x += xs) nCols++;
  for (let y = 1; y < h; y++) {
    const base = y * w * 4;
    const prev = base - w * 4;
    const a = y * 3;
    for (let x = 0; x < w; x += xs) {
      const o = x * 4;
      ay[a] += rgba[base + o] - rgba[prev + o];
      ay[a + 1] += rgba[base + o + 1] - rgba[prev + o + 1];
      ay[a + 2] += rgba[base + o + 2] - rgba[prev + o + 2];
    }
  }
  const col = new Float64Array(w);
  const row = new Float64Array(h);
  for (let x = 0; x < w; x++) col[x] = (Math.abs(ax[x * 3]) + Math.abs(ax[x * 3 + 1]) + Math.abs(ax[x * 3 + 2])) / (nRows * 255);
  for (let y = 0; y < h; y++) row[y] = (Math.abs(ay[y * 3]) + Math.abs(ay[y * 3 + 1]) + Math.abs(ay[y * 3 + 2])) / (nCols * 255);
  return { col, row };
}

/** The longest stretch of a profile that is busy with edges: where the patches are. */
function patchRun(prof: Float64Array, win: number): [number, number] | null {
  const n = prof.length;
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + prof[i];
  const half = win >> 1;
  const sm = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n, i + half + 1);
    sm[i] = (pre[b] - pre[a]) / (b - a);
  }
  const sorted = Float64Array.from(sm).sort();
  // the patches cover most of the axis, so the 60th percentile sits inside them
  const t = 0.3 * sorted[Math.floor(0.6 * (n - 1))];
  if (!(t > 0)) return null;
  let best: [number, number] | null = null;
  let start = -1;
  for (let i = 0; i <= n; i++) {
    const on = i < n && sm[i] > t;
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      if (!best || i - start > best[1] - best[0]) best = [start, i];
      start = -1;
    }
  }
  return best;
}

/**
 * Fit the patch grid to one axis: the chart's outer edge `o` and scale `s`.
 * Each edge is first scaled against its neighbourhood, so a faint patch boundary counts as much
 * as a strong one and a single hard edge (a frame around the chart) can't pull the grid off.
 */
function fitAxis(prof: Float64Array, run: [number, number], win: number) {
  const n = prof.length;
  const s0 = Math.max(0.05, (run[1] - run[0] - win) / (SIDE * PATCH));
  const o0 = run[0] + win / 2 - BORDER * s0;

  // local-peak normalisation, with a floor so quiet areas stay quiet
  const rad = Math.max(1, Math.ceil(0.4 * PATCH * s0));
  const peaks: number[] = [];
  for (let i = Math.max(1, run[0]); i < Math.min(n - 1, run[1]); i++) {
    if (prof[i] > 0 && prof[i] >= prof[i - 1] && prof[i] >= prof[i + 1]) peaks.push(prof[i]);
  }
  // typical boundary strength: the median of the strongest peaks, about one per patch boundary
  // (grain adds many weaker peaks between boundaries, which must not set the scale)
  peaks.sort((x, y) => y - x);
  const top = peaks.slice(0, SIDE + 1);
  const floor = Math.max(1e-6, 0.5 * (top[top.length >> 1] ?? 0));
  const pn = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = Math.max(0, i - rad); j <= Math.min(n - 1, i + rad); j++) m = Math.max(m, prof[j]);
    pn[i] = prof[i] / Math.max(m, floor);
  }
  const blur = (src: Float64Array, kernel: number[]) => {
    const out = new Float64Array(n);
    const r = kernel.length >> 1;
    const tot = kernel.reduce((x, y) => x + y, 0);
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let k = -r; k <= r; k++) v += (src[i + k] ?? 0) * kernel[k + r];
      out[i] = v / tot;
    }
    return out;
  };
  const coarse = blur(pn, [1, 2, 3, 2, 1]);
  const fine = blur(pn, [1, 2, 1]);
  const at = (p: Float64Array, pos: number) => {
    const i = Math.floor(pos);
    if (i < 0 || i >= n - 1) return 0;
    const f = pos - i;
    return p[i] * (1 - f) + p[i + 1] * f;
  };
  const score = (p: Float64Array, o: number, s: number) => {
    let inside = 0;
    for (let k = 0; k <= SIDE; k++) inside += at(p, o + (BORDER + PATCH * k) * s);
    // the grey border should be quiet: penalise edges one patch outside the grid
    const outside = at(p, o + (BORDER - PATCH) * s) + at(p, o + (BORDER + PATCH * (SIDE + 1)) * s);
    return inside - 3 * outside;
  };

  let best = { o: o0, s: s0, v: -Infinity };
  const span = 3 * PATCH * s0;
  for (let d = -0.04; d <= 0.04 + 1e-9; d += 0.0008) {
    const sc = s0 * (1 + d);
    for (let o = o0 - span; o <= o0 + span; o += 0.5) {
      const v = score(coarse, o, sc);
      if (v > best.v) best = { o, s: sc, v };
    }
  }
  const c = best;
  best = { ...c, v: -Infinity };
  for (let d = -0.0015; d <= 0.0015 + 1e-9; d += 0.0001) {
    const sc = c.s * (1 + d);
    for (let o = c.o - 1; o <= c.o + 1 + 1e-9; o += 0.05) {
      const v = score(fine, o, sc);
      if (v > best.v) best = { o, s: sc, v };
    }
  }
  // quality: edges on the grid lines versus the average across the grid
  let onGrid = 0;
  for (let k = 0; k <= SIDE; k++) onGrid += at(fine, best.o + (BORDER + PATCH * k) * best.s);
  onGrid /= SIDE + 1;
  const lo = Math.max(0, Math.floor(best.o + BORDER * best.s));
  const hi = Math.min(n, Math.ceil(best.o + (SIZE - BORDER) * best.s));
  let mean = 0;
  for (let i = lo; i < hi; i++) mean += fine[i];
  mean /= Math.max(1, hi - lo);
  return { o: best.o, s: best.s, quality: mean > 0 ? onGrid / mean : 0 };
}

/** Locate the chart's patch grid in an image. Returns null when it can't be found with confidence. */
export function locateChart(rgba: ArrayLike<number>, w: number, h: number): ChartGeometry | null {
  if (w < 200 || h < 200) return null;
  const { col, row } = edgeProfiles(rgba, w, h);
  // wide enough to bridge a couple of boundaries that happen to cancel out
  const win = Math.ceil((3 * Math.min(w, h) * PATCH) / SIZE) + 3;
  const rx = patchRun(col, win);
  const ry = patchRun(row, win);
  if (!rx || !ry) return null;
  const fx = fitAxis(col, rx, win);
  const fy = fitAxis(row, ry, win);
  if (fx.quality < 2.5 || fy.quality < 2.5) return null;
  const ratio = fx.s / fy.s;
  if (ratio < 0.85 || ratio > 1.18) return null;
  return { x: fx.o, y: fy.o, sx: fx.s, sy: fy.s };
}

/* ---------------- reading it ---------------- */

/**
 * Read an edited chart. `rgba` must already be sRGB (the browser's canvas does the
 * Display P3 -> sRGB conversion when it decodes a tagged image).
 *
 * When the image is the whole chart (the normal case) this reads it exactly as Extra Sauce does.
 * Otherwise it finds the chart inside the image first: framed, padded, slightly cropped into the
 * border, or stretched exports all work.
 */
export function readExport(rgba: ArrayLike<number>, w: number, h: number): ChartReading {
  const notes: string[] = [];
  const warnings: string[] = [];
  const squareish = Math.abs(w - h) <= Math.max(w, h) * 0.01;
  const whole: ChartGeometry = { x: 0, y: 0, sx: w / SIZE, sy: w / SIZE };
  const found = locateChart(rgba, w, h);

  let g: ChartGeometry;
  let placement: "whole" | "found";
  const tol = Math.max(1.5, 0.15 * PATCH * whole.sx);
  const tol2 = Math.max(3, 0.003 * w);
  const agrees =
    !!found &&
    Math.abs(found.x) <= tol && Math.abs(found.y) <= tol &&
    Math.abs(found.sx * SIZE - w) <= tol2 && Math.abs(found.sy * SIZE - w) <= tol2;
  if (squareish && (agrees || !found)) {
    g = whole;
    placement = "whole";
  } else if (found) {
    g = found;
    placement = "found";
  } else {
    throw new ChartError(
      `It's ${w}×${h}, and the whole chart couldn't be found in it. Was it cropped? Export the whole chart.`,
    );
  }

  if (placement === "found") {
    const left = g.x + BORDER * g.sx, right = g.x + (SIZE - BORDER) * g.sx;
    const top = g.y + BORDER * g.sy, bottom = g.y + (SIZE - BORDER) * g.sy;
    const slack = PATCH * Math.min(g.sx, g.sy) * 0.2;
    if (left < -slack || top < -slack || right > w + slack || bottom > h + slack) {
      throw new ChartError("Part of the chart's colour patches are cut off. Export the whole chart, without cropping.");
    }
    const cw = SIZE * g.sx, ch = SIZE * g.sy;
    const cropped = g.x < -1 || g.y < -1 || g.x + cw > w + 1 || g.y + ch > h + 1;
    const framed = g.x > 2 || g.y > 2 || g.x + cw < w - 2 || g.y + ch < h - 2;
    if (cropped) notes.push("The chart's edge was cropped a little. All the patches are there, so the LUT isn't affected.");
    if (framed && !cropped) notes.push("Found the chart inside a larger image (the app may have added a frame) and read it from there.");
    const stretch = g.sx / g.sy;
    if (Math.abs(stretch - 1) > 0.01) notes.push(`The export was stretched ${Math.round(Math.abs(stretch - 1) * 100)}%; corrected for it.`);
  }

  const scale = (g.sx + g.sy) / 2;
  if (Math.abs(scale - 1) > 0.01) {
    notes.push(
      placement === "whole"
        ? `Exported at ${w}px instead of ${SIZE}px; scaled to match.`
        : `The chart is ${Math.round(SIZE * scale)}px instead of ${SIZE}px; scaled to match.`,
    );
  }
  if (scale < 0.6) {
    warnings.push(
      "The export is quite small, so patches blur into each other. Export at full size if the app allows it.",
    );
  }

  const at = (y: number, x: number, c: number) => rgba[(y * w + x) * 4 + c] / 255;

  // sample the middle half of each patch (per-channel median, like numpy)
  const half = Math.max(1, Math.floor(PATCH * Math.min(g.sx, g.sy) * 0.25));
  const cx = Array.from({ length: SIDE }, (_, k) => roundHalfEven(g.x + (BORDER + (k + 0.5) * PATCH) * g.sx));
  const cy = Array.from({ length: SIDE }, (_, k) => roundHalfEven(g.y + (BORDER + (k + 0.5) * PATCH) * g.sy));
  const lut = new Float64Array(LEVELS ** 3 * 3);
  const bufs: number[][] = [[], [], []];
  let patchNoiseSum = 0;
  for (let i = 0; i < SIDE; i++) {
    const y = cy[i];
    for (let j = 0; j < SIDE; j++) {
      const x = cx[j];
      bufs[0].length = bufs[1].length = bufs[2].length = 0;
      for (let yy = Math.max(0, y - half); yy < Math.min(h, y + half); yy++) {
        for (let xx = Math.max(0, x - half); xx < Math.min(w, x + half); xx++) {
          bufs[0].push(at(yy, xx, 0));
          bufs[1].push(at(yy, xx, 1));
          bufs[2].push(at(yy, xx, 2));
        }
      }
      const o = (i * SIDE + j) * 3;
      let worst = 0;
      for (let c = 0; c < 3; c++) {
        const v = bufs[c];
        if (!v.length) throw new ChartError("Part of the chart's colour patches are cut off. Export the whole chart, without cropping.");
        let m = 0, q = 0;
        for (const e of v) { m += e; q += e * e; }
        m /= v.length;
        worst = Math.max(worst, Math.sqrt(Math.max(0, q / v.length - m * m)));
        lut[o + c] = median(v);
      }
      patchNoiseSum += worst;
    }
  }
  const patchNoise = (patchNoiseSum / (SIDE * SIDE)) * 255;

  // border: should be one even colour all round if the preset is purely a colour mapping
  const b = Math.max(2, Math.floor(BORDER * Math.min(g.sx, g.sy) * 0.25));
  // sampling spots: [y, x, half-size]. For a whole chart, exactly where Extra Sauce looks; for a
  // found chart, the middle of whatever is left of the border on each side.
  const spots: [number, number, number][] = [];
  if (placement === "whole") {
    const mid = Math.floor((BORDER * whole.sx) / 2);
    const xsPos = [mid, Math.floor(w / 2), w - mid];
    const ysPos = [mid, Math.floor(h / 2), h - mid];
    for (let yi = 0; yi < 3; yi++)
      for (let xi = 0; xi < 3; xi++) if (!(yi === 1 && xi === 1)) spots.push([ysPos[yi], xsPos[xi], b]);
  } else {
    const band = (start: number, s: number, limit: number) => {
      const c0 = start, c1 = start + SIZE * s;
      const bands: ([number, number] | null)[] = [
        [Math.max(0, c0), Math.min(limit, c0 + BORDER * s)],
        null,
        [Math.max(0, c1 - BORDER * s), Math.min(limit, c1)],
      ];
      return bands.map((bd, i): [number, number] | null => {
        if (i === 1) return [Math.floor(start + (SIZE * s) / 2), b];
        if (!bd || bd[1] - bd[0] < 4) return null;
        return [Math.floor((bd[0] + bd[1]) / 2), Math.min(b, Math.floor((bd[1] - bd[0]) / 2) - 1)];
      });
    };
    const bx = band(g.x, g.sx, w), by = band(g.y, g.sy, h);
    for (let yi = 0; yi < 3; yi++)
      for (let xi = 0; xi < 3; xi++) {
        if (yi === 1 && xi === 1) continue;
        const X = bx[xi], Y = by[yi];
        if (!X || !Y) continue;
        const r = Math.min(X[1], Y[1]);
        if (r >= 1 && Y[0] - r >= 0 && Y[0] + r <= h && X[0] - r >= 0 && X[0] + r <= w) spots.push([Y[0], X[0], r]);
      }
  }
  let spread = 0;
  let noise = 0;
  if (spots.length < 3) {
    notes.push("Too little of the grey border is left to check for a vignette or grain.");
  } else {
    if (spots.length < 8) notes.push("Part of the grey border was cut off, so the vignette and grain checks used the edges that are left.");
    const means: number[][] = [];
    const stds: number[] = [];
    for (const [y, x, r] of spots) {
      const sum = [0, 0, 0];
      const sq = [0, 0, 0];
      let n = 0;
      for (let yy = y - r; yy < y + r; yy++) {
        for (let xx = x - r; xx < x + r; xx++) {
          for (let c = 0; c < 3; c++) {
            const v = at(yy, xx, c);
            sum[c] += v;
            sq[c] += v * v;
          }
          n++;
        }
      }
      const m = sum.map((s) => s / n);
      means.push(m.map((v) => v * 255));
      stds.push(Math.max(...m.map((mc, c) => Math.sqrt(Math.max(0, sq[c] / n - mc * mc)))));
    }
    for (let c = 0; c < 3; c++) {
      const col = means.map((m) => m[c]);
      spread = Math.max(spread, Math.max(...col) - Math.min(...col));
    }
    noise = (stds.reduce((a, v) => a + v, 0) / stds.length) * 255;
    if (spread > 4) {
      warnings.push(
        `The border isn't even (it varies by ${Math.round(spread)}/255), so the preset probably adds a vignette or light leak. The LUT holds the colour only; add the vignette back with your editor's sliders.`,
      );
    }
    if (noise > 6) {
      warnings.push(
        "The border is grainy, so the preset probably adds grain. The LUT ignores grain; use your editor's grain slider for that.",
      );
    }
  }
  if (patchNoise > Math.max(12, 2.5 * noise)) {
    warnings.push(
      "The patches aren't clean: they look blurred, sharpened or slightly misaligned. Export the chart at full size, with no other edits, for the most accurate LUT.",
    );
  }

  let shift = 0;
  for (let idx = 0; idx < LEVELS ** 3; idx++) {
    const ident = [
      Math.floor(idx / (LEVELS * LEVELS)) / (LEVELS - 1),
      (Math.floor(idx / LEVELS) % LEVELS) / (LEVELS - 1),
      (idx % LEVELS) / (LEVELS - 1),
    ];
    for (let c = 0; c < 3; c++) shift += Math.abs(lut[idx * 3 + c] - ident[c]);
  }
  const meanShift = (shift / lut.length) * 255;
  if (meanShift < 1.5) {
    warnings.push("This looks almost identical to the blank chart. Was the preset applied?");
  }

  return {
    lut, warnings, notes, geometry: g, placement,
    stats: { borderSpread: spread, borderNoise: noise, patchNoise, meanShift, scale },
  };
}

/** Catmull-Rom resampling matrix (nOut x nIn) on the unit interval, ends clamped. */
function cubicWeights(nIn: number, nOut: number): Float64Array {
  const W = new Float64Array(nOut * nIn);
  for (let o = 0; o < nOut; o++) {
    const t = nOut === 1 ? 0 : (o * (nIn - 1)) / (nOut - 1);
    const i = Math.min(Math.floor(t), nIn - 2);
    const f = t - i;
    const ws = [
      (-(f ** 3) + 2 * f ** 2 - f) / 2,
      (3 * f ** 3 - 5 * f ** 2 + 2) / 2,
      (-3 * f ** 3 + 4 * f ** 2 + f) / 2,
      (f ** 3 - f ** 2) / 2,
    ];
    for (let k = 0; k < 4; k++) {
      const idx = Math.min(Math.max(i - 1 + k, 0), nIn - 1);
      W[o * nIn + idx] += ws[k];
    }
  }
  return W;
}

/** Resample an n^3 LUT ([r][g][b][c]) to size `out` with separable Catmull-Rom, clipped to 0-1. */
export function resample(lut: Float64Array, n: number, out: number): Float64Array {
  const W = cubicWeights(n, out);
  // along r
  const a = new Float64Array(out * n * n * 3);
  for (let p = 0; p < out; p++)
    for (let i = 0; i < n; i++) {
      const wgt = W[p * n + i];
      if (!wgt) continue;
      for (let q = 0; q < n * n * 3; q++) a[p * n * n * 3 + q] += wgt * lut[i * n * n * 3 + q];
    }
  // along g
  const bArr = new Float64Array(out * out * n * 3);
  for (let p = 0; p < out; p++)
    for (let g = 0; g < out; g++)
      for (let j = 0; j < n; j++) {
        const wgt = W[g * n + j];
        if (!wgt) continue;
        const src = (p * n + j) * n * 3;
        const dst = (p * out + g) * n * 3;
        for (let q = 0; q < n * 3; q++) bArr[dst + q] += wgt * a[src + q];
      }
  // along b
  const res = new Float64Array(out * out * out * 3);
  for (let p = 0; p < out * out; p++)
    for (let bb = 0; bb < out; bb++)
      for (let k = 0; k < n; k++) {
        const wgt = W[bb * n + k];
        if (!wgt) continue;
        for (let c = 0; c < 3; c++) res[(p * out + bb) * 3 + c] += wgt * bArr[(p * n + k) * 3 + c];
      }
  for (let i = 0; i < res.length; i++) res[i] = Math.min(1, Math.max(0, res[i]));
  return res;
}

/** .cube text. Input is [r][g][b][c]; .cube order has red changing fastest. */
export function writeCube(lut: Float64Array, n: number, title: string): string {
  const safe = title.replace(/["\r\n]/g, "'");
  const lines = [`TITLE "${safe}"`, `LUT_3D_SIZE ${n}`, "DOMAIN_MIN 0 0 0", "DOMAIN_MAX 1 1 1"];
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const o = ((r * n + g) * n + b) * 3;
        lines.push(`${lut[o].toFixed(6)} ${lut[o + 1].toFixed(6)} ${lut[o + 2].toFixed(6)}`);
      }
  return lines.join("\n") + "\n";
}

/** Change the TITLE line of a .cube. */
export function retitle(cube: string, name: string): string {
  return cube.replace(/^TITLE ".*"$/m, `TITLE "${name.replace(/["\r\n]/g, "'")}"`);
}

/** Parse a .cube back to [r][g][b][c] (used for previews of saved LUTs). */
export function parseCube(text: string): { lut: Float32Array; n: number } {
  let n = 0;
  const vals: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("LUT_3D_SIZE")) n = parseInt(line.split(/\s+/)[1], 10);
    else if (/^[-\d.]/.test(line)) vals.push(...line.split(/\s+/).map(Number));
  }
  if (!n || vals.length !== n ** 3 * 3) throw new Error("Not a valid 3D .cube file.");
  const lut = new Float32Array(n ** 3 * 3);
  let i = 0;
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++, i += 3) {
        const o = ((r * n + g) * n + b) * 3;
        lut[o] = vals[i];
        lut[o + 1] = vals[i + 1];
        lut[o + 2] = vals[i + 2];
      }
  return { lut, n };
}

/** Mix a LUT back toward "no change": strength 1 is the LUT as made, 0 does nothing. */
export function blendLut(lut: ArrayLike<number>, n: number, strength: number): Float64Array {
  const out = new Float64Array(n ** 3 * 3);
  const k = Math.min(1, Math.max(0, strength));
  for (let r = 0; r < n; r++)
    for (let g = 0; g < n; g++)
      for (let b = 0; b < n; b++) {
        const o = ((r * n + g) * n + b) * 3;
        const id = [r / (n - 1), g / (n - 1), b / (n - 1)];
        for (let c = 0; c < 3; c++) out[o + c] = id[c] + k * (lut[o + c] - id[c]);
      }
  return out;
}

/** Apply an n^3 LUT ([r][g][b][c]) to RGBA pixels in place, trilinear, with optional strength 0-1. */
export function applyLut(px: Uint8ClampedArray, lut: ArrayLike<number>, n: number, strength = 1): void {
  const m = n - 1;
  // per-value lookup tables: lower grid index (pre-multiplied into an offset) and fraction
  const i0 = new Int32Array(256), fr = new Float32Array(256);
  for (let v = 0; v < 256; v++) {
    const t = (v / 255) * m;
    const k = Math.min(Math.floor(t), m - 1);
    i0[v] = k;
    fr[v] = t - k;
  }
  const L = Float32Array.from(lut as ArrayLike<number>);
  const sR = n * n * 3, sG = n * 3, sB = 3;
  const k = strength;
  for (let i = 0; i < px.length; i += 4) {
    const R = px[i], G = px[i + 1], B = px[i + 2];
    const fr0 = fr[R], fg = fr[G], fb = fr[B];
    const base = i0[R] * sR + i0[G] * sG + i0[B] * sB;
    const w000 = (1 - fr0) * (1 - fg) * (1 - fb), w100 = fr0 * (1 - fg) * (1 - fb);
    const w010 = (1 - fr0) * fg * (1 - fb), w110 = fr0 * fg * (1 - fb);
    const w001 = (1 - fr0) * (1 - fg) * fb, w101 = fr0 * (1 - fg) * fb;
    const w011 = (1 - fr0) * fg * fb, w111 = fr0 * fg * fb;
    for (let c = 0; c < 3; c++) {
      const o = base + c;
      const out =
        L[o] * w000 + L[o + sR] * w100 + L[o + sG] * w010 + L[o + sR + sG] * w110 +
        L[o + sB] * w001 + L[o + sR + sB] * w101 + L[o + sG + sB] * w011 + L[o + sR + sG + sB] * w111;
      const src = px[i + c] / 255;
      px[i + c] = Math.round((src + k * (out - src)) * 255);
    }
  }
}
