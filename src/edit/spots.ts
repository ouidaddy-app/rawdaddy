/**
 * Spot removal: dust, sensor spots, wires and small distractions.
 *
 * A spot is a dab or a brushed stroke on the photo, with a source it copies from. It is kept in the
 * coordinates of the upright photo (0..1, before turning, straightening and cropping), so it stays
 * on the dust when the framing changes, and the same spots can go onto other photos of a shoot
 * (sensor dust sits in the same place). Spots are applied to the picture first, before any colour
 * or tone work, at whatever size is being drawn: the preview, the 100 % view, an export.
 *
 * Heal copies the source's texture and matches it to the light and colour around the spot: the
 * difference between the spot's surroundings and the source's surroundings is spread smoothly
 * across the spot (a membrane, filled by pull-push), then added to the source. Clone copies as is.
 */

export type SpotMode = "heal" | "clone";
export interface Spot {
  id: string;
  mode: SpotMode;
  /** the dab (one point) or stroke, as x, y pairs, 0..1 of the upright photo */
  pts: number[];
  /** radius, as a fraction of the upright photo's height */
  r: number;
  /** soft edge, 0..100 */
  feather: number;
  /** 0..100 */
  opacity: number;
  /** where it copies from: the offset of the source, 0..1 of width and height */
  dx: number;
  dy: number;
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
export const MAX_SPOTS = 400;
const MAX_POINTS = 4000;

export function normalizeSpots(raw: unknown): Spot[] {
  if (!Array.isArray(raw)) return [];
  const out: Spot[] = [];
  for (const s of raw.slice(0, MAX_SPOTS)) {
    if (!s || typeof s !== "object") continue;
    const o = s as Partial<Spot>;
    const pts = Array.isArray(o.pts) ? o.pts.slice(0, MAX_POINTS * 2).map((v) => num(v, -0.5, 1.5, 0)) : [];
    if (pts.length < 2) continue;
    if (pts.length % 2) pts.pop();
    out.push({
      id: typeof o.id === "string" && o.id ? o.id.slice(0, 24) : Math.random().toString(36).slice(2, 10),
      mode: o.mode === "clone" ? "clone" : "heal",
      pts,
      r: num(o.r, 0.0005, 0.25, 0.01),
      feather: num(o.feather, 0, 100, 40),
      opacity: num(o.opacity, 0, 100, 100),
      dx: num(o.dx, -1.5, 1.5, 0.03),
      dy: num(o.dy, -1.5, 1.5, 0),
    });
  }
  return out;
}

export const newSpotId = () => Math.random().toString(36).slice(2, 10);

/** Spot size slider (1..100) ↔ radius as a fraction of the photo's height. */
export const spotRadius = (size: number) => 0.0015 + (Math.max(1, Math.min(100, size)) / 100) ** 1.7 * 0.12;

/* ---------- geometry in pixels ---------- */

export interface PxSpot {
  mode: SpotMode;
  /** points in pixels of the buffer */
  pts: number[];
  R: number;
  feather: number;
  opacity: number;
  /** source offset in whole pixels */
  ox: number;
  oy: number;
}

/** A spot in pixels of a picture that shows the whole photo at W × H, offset by (ax, ay). */
export function toPx(s: Spot, W: number, H: number, ax = 0, ay = 0): PxSpot {
  const pts: number[] = [];
  for (let i = 0; i < s.pts.length; i += 2) pts.push(s.pts[i] * W - ax, s.pts[i + 1] * H - ay);
  return { mode: s.mode, pts, R: Math.max(0.75, s.r * H), feather: s.feather, opacity: s.opacity, ox: Math.round(s.dx * W), oy: Math.round(s.dy * H) };
}

/** The pixels a spot reads and writes (target with its ring, and its source), in its own pixels. */
export function spotBox(p: PxSpot): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < p.pts.length; i += 2) {
    x0 = Math.min(x0, p.pts[i]);
    x1 = Math.max(x1, p.pts[i]);
    y0 = Math.min(y0, p.pts[i + 1]);
    y1 = Math.max(y1, p.pts[i + 1]);
  }
  const m = p.R + 4;
  const X0 = Math.min(x0, x0 + p.ox) - m, Y0 = Math.min(y0, y0 + p.oy) - m, X1 = Math.max(x1, x1 + p.ox) + m, Y1 = Math.max(y1, y1 + p.oy) + m;
  const x = Math.floor(X0), y = Math.floor(Y0);
  return { x, y, w: Math.ceil(X1) - x + 1, h: Math.ceil(Y1) - y + 1 };
}

/** Distance from (x, y) to a polyline (a single point is a dab). */
function distTo(pts: number[], x: number, y: number): number {
  if (pts.length === 2) return Math.hypot(x - pts[0], y - pts[1]);
  let best = Infinity;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3];
    const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L)) : 0;
    const d = Math.hypot(x - ax - t * vx, y - ay - t * vy);
    if (d < best) best = d;
  }
  return best;
}

/* ---------- the membrane ---------- */

/**
 * Fill unknown values smoothly from known ones (pull-push): average the known values down a
 * pyramid, then on the way back up each pixel keeps what it knows and takes the rest from the
 * level below. vals has c channels per pixel; known[i] is 0..1.
 */
export function pullPush(vals: Float32Array, known: Float32Array, w: number, h: number, c: number): void {
  if (w <= 1 && h <= 1) return;
  const W = (w + 1) >> 1, H = (h + 1) >> 1;
  const cv = new Float32Array(W * H * c), ck = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let wsum = 0;
      const acc = [0, 0, 0, 0];
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const sx = 2 * x + dx, sy = 2 * y + dy;
          if (sx >= w || sy >= h) continue;
          const i = sy * w + sx, k = known[i];
          if (!k) continue;
          wsum += k;
          for (let ch = 0; ch < c; ch++) acc[ch] += vals[i * c + ch] * k;
        }
      const j = y * W + x;
      ck[j] = Math.min(1, wsum);
      if (wsum) for (let ch = 0; ch < c; ch++) cv[j * c + ch] = acc[ch] / wsum;
    }
  pullPush(cv, ck, W, H, c);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(H - 1, Math.max(0, (y - 0.5) / 2)), y0 = Math.floor(fy), y1 = Math.min(H - 1, y0 + 1), ay = fy - y0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, k = known[i];
      if (k >= 1) continue;
      const fx = Math.min(W - 1, Math.max(0, (x - 0.5) / 2)), x0 = Math.floor(fx), x1 = Math.min(W - 1, x0 + 1), ax = fx - x0;
      for (let ch = 0; ch < c; ch++) {
        const a = cv[(y0 * W + x0) * c + ch] * (1 - ax) + cv[(y0 * W + x1) * c + ch] * ax;
        const b = cv[(y1 * W + x0) * c + ch] * (1 - ax) + cv[(y1 * W + x1) * c + ch] * ax;
        const v = a * (1 - ay) + b * ay;
        vals[i * c + ch] = vals[i * c + ch] * k + v * (1 - k);
      }
    }
  }
}

/**
 * Apply one spot to an RGBA buffer (bw × bh) in place. Pixels outside the buffer are read as the
 * nearest edge pixel; the source is read from the buffer as it was before this spot.
 */
export function healBuffer(px: Uint8ClampedArray, bw: number, bh: number, p: PxSpot): void {
  const box = spotBox(p);
  // the target's own box (spot and its ring), clipped to the buffer
  const ring = Math.max(2, Math.min(6, p.R * 0.15));
  let tx0 = Infinity, ty0 = Infinity, tx1 = -Infinity, ty1 = -Infinity;
  for (let i = 0; i < p.pts.length; i += 2) {
    tx0 = Math.min(tx0, p.pts[i]);
    tx1 = Math.max(tx1, p.pts[i]);
    ty0 = Math.min(ty0, p.pts[i + 1]);
    ty1 = Math.max(ty1, p.pts[i + 1]);
  }
  const m = p.R + ring + 1;
  const x0 = Math.max(0, Math.floor(tx0 - m)), y0 = Math.max(0, Math.floor(ty0 - m));
  const x1 = Math.min(bw - 1, Math.ceil(tx1 + m)), y1 = Math.min(bh - 1, Math.ceil(ty1 + m));
  if (x1 < x0 || y1 < y0 || box.w <= 0) return;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, n = w * h;
  const at = (x: number, y: number) => (Math.min(bh - 1, Math.max(0, y)) * bw + Math.min(bw - 1, Math.max(0, x))) * 4;
  // distances, source pixels and the target as it is
  const d = new Float32Array(n), src = new Float32Array(n * 3), dst = new Float32Array(n * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, X = x0 + x, Y = y0 + y;
      d[i] = distTo(p.pts, X, Y);
      const s = at(X + p.ox, Y + p.oy), t = (Y * bw + X) * 4;
      for (let c = 0; c < 3; c++) {
        src[i * 3 + c] = px[s + c];
        dst[i * 3 + c] = px[t + c];
      }
    }
  // how much of each pixel the spot covers
  const inner = p.R * (1 - (p.feather / 100) * 0.85), op = p.opacity / 100;
  const cover = (di: number) => (di <= inner ? 1 : di >= p.R ? 0 : ((p.R - di) / (p.R - inner)) ** 2 * (3 - (2 * (p.R - di)) / (p.R - inner))) * op;
  let fix: Float32Array | null = null;
  if (p.mode === "heal") {
    // the difference around the spot, spread across it
    fix = new Float32Array(n * 3);
    const known = new Float32Array(n);
    for (let i = 0; i < n; i++)
      if (d[i] > p.R && d[i] <= p.R + ring) {
        known[i] = 1;
        for (let c = 0; c < 3; c++) fix[i * 3 + c] = dst[i * 3 + c] - src[i * 3 + c];
      }
    pullPush(fix, known, w, h, 3);
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, k = cover(d[i]);
      if (k <= 0) continue;
      const t = ((y0 + y) * bw + x0 + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = src[i * 3 + c] + (fix ? fix[i * 3 + c] : 0);
        px[t + c] = dst[i * 3 + c] * (1 - k) + v * k;
      }
    }
}

/* ---------- choosing a source ---------- */

/**
 * The best place to copy from: offsets around the spot, scored by how well the source's
 * surroundings match the spot's (so the patch blends), with a little preference for nearby ones.
 * Works on any RGBA buffer that shows the photo; returns the offset in that buffer's pixels.
 */
export function findSource(px: Uint8ClampedArray, bw: number, bh: number, pts: number[], R: number): { ox: number; oy: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x0 = Math.min(x0, pts[i]);
    x1 = Math.max(x1, pts[i]);
    y0 = Math.min(y0, pts[i + 1]);
    y1 = Math.max(y1, pts[i + 1]);
  }
  const ext = Math.max(x1 - x0, y1 - y0) / 2;
  // sample the ring around the spot
  const ring: [number, number][] = [];
  const step = Math.max(1, Math.round(R / 6));
  for (let y = Math.floor(y0 - R * 1.7); y <= y1 + R * 1.7; y += step)
    for (let x = Math.floor(x0 - R * 1.7); x <= x1 + R * 1.7; x += step) {
      const dd = distTo(pts, x, y);
      if (dd > R * 1.1 && dd <= R * 1.7 && x >= 0 && y >= 0 && x < bw && y < bh) ring.push([x, y]);
    }
  const lum = (i: number) => px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
  let best = { ox: Math.round(2.5 * R + ext * 2), oy: 0 }, bestScore = Infinity;
  for (const dist of [2.4, 3.2, 4.4, 6])
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2 + (dist === 3.2 ? Math.PI / 16 : 0);
      const r = dist * R + 2 * ext;
      const ox = Math.round(Math.cos(ang) * r), oy = Math.round(Math.sin(ang) * r);
      // the whole source must be in the picture
      if (x0 + ox - R * 1.7 < 0 || y0 + oy - R * 1.7 < 0 || x1 + ox + R * 1.7 >= bw || y1 + oy + R * 1.7 >= bh) continue;
      let s = 0;
      for (const [x, y] of ring) {
        const i = (y * bw + x) * 4, j = ((y + oy) * bw + x + ox) * 4;
        const dl = lum(i) - lum(j);
        s += dl * dl + 0.5 * ((px[i] - px[j]) ** 2 + (px[i + 2] - px[j + 2]) ** 2) / 2;
      }
      s = (s / Math.max(1, ring.length)) * (1 + 0.04 * dist);
      if (s < bestScore) {
        bestScore = s;
        best = { ox, oy };
      }
    }
  return best;
}

/* ---------- on a canvas ---------- */

/**
 * Apply spots to a canvas that shows the photo (whole: at = 0, 0 and the canvas size; or a piece of
 * it, the 100 % loupe: at = where the canvas sits in a photo of size W × H). Each spot reads and
 * writes only its own area.
 */
export function healCanvas(ctx: CanvasRenderingContext2D, spots: Spot[] | undefined, W: number, H: number, ax = 0, ay = 0): void {
  if (!spots?.length) return;
  const cw = ctx.canvas.width, ch = ctx.canvas.height;
  for (const s of spots) {
    if (s.opacity <= 0) continue;
    const p = toPx(s, W, H, ax, ay);
    const b = spotBox(p);
    const x = Math.max(0, b.x), y = Math.max(0, b.y), w = Math.min(cw, b.x + b.w) - x, h = Math.min(ch, b.y + b.h) - y;
    if (w <= 0 || h <= 0) continue;
    // the spot's own target must touch this canvas
    const img = ctx.getImageData(x, y, w, h);
    const local: PxSpot = { ...p, pts: p.pts.map((v, i) => v - (i % 2 ? y : x)) };
    healBuffer(img.data, w, h, local);
    ctx.putImageData(img, x, y);
  }
}

/** The area a piece of the photo needs so the spots touching it can read their sources (pixels of W × H). */
export function spotReach(spots: Spot[] | undefined, W: number, H: number, box: { x: number; y: number; w: number; h: number }) {
  let { x, y } = box, x1 = box.x + box.w, y1 = box.y + box.h;
  for (const s of spots ?? []) {
    const p = toPx(s, W, H);
    const b = spotBox(p);
    if (b.x > box.x + box.w || b.y > box.y + box.h || b.x + b.w < box.x || b.y + b.h < box.y) continue;
    x = Math.min(x, b.x);
    y = Math.min(y, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  x = Math.max(0, x);
  y = Math.max(0, y);
  return { x, y, w: Math.min(W, x1) - x, h: Math.min(H, y1) - y };
}
