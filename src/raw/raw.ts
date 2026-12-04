/**
 * RAW files, developed on this device with LibRaw (LGPL-2.1 / CDDL-1.0) compiled to WebAssembly by
 * libraw-wasm (ISC). The engine (worker.js + libraw.wasm, about 1.5 MB) is self-hosted in /raw and
 * loaded the first time a RAW file is opened. Nothing is uploaded.
 *
 * A RAW file is "developed" once into an 8-bit sRGB picture (camera white balance by default), then
 * edited like any other photo. Previews use LibRaw's half-size mode (about 1 s for 40 MP); exports
 * develop at full size.
 */

export const RAW_EXT = /\.(raf|dng|nef|nrw|cr2|cr3|crw|arw|srf|sr2|orf|rw2|rwl|pef|srw|3fr|fff|iiq|erf|mef|mos|mrw|x3f|raw|kdc|dcr)$/i;
export const RAW_ACCEPT = ".raf,.dng,.nef,.nrw,.cr2,.cr3,.arw,.srf,.sr2,.orf,.rw2,.rwl,.pef,.srw,.3fr,.fff,.iiq,.erf,.x3f";

import { rawKey, type RawDev } from "./dev";
import { autoScale } from "./tone";
export { DEFAULT_RAW, normalizeRaw, rawKey, type RawDev } from "./dev";

const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len));

/** Whether a file is a camera RAW file, by name or, failing that, by its first bytes. */
export async function isRawFile(file: Blob): Promise<boolean> {
  const name = (file as File).name;
  if (name && RAW_EXT.test(name)) return true;
  if (name && /\.(jpe?g|png|webp|heic|heif|avif|gif|tiff?)$/i.test(name)) return false;
  const b = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (ascii(b, 0, 15) === "FUJIFILMCCD-RAW") return true; // RAF
  if (ascii(b, 4, 8) === "ftypcrx ") return true; // CR3
  if (ascii(b, 0, 4) === "IIRO" || ascii(b, 0, 4) === "IIRS" || ascii(b, 0, 4) === "MMOR") return true; // ORF
  if (b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x55 && b[3] === 0) return true; // RW2
  return false;
}

export interface RawInfo {
  make: string;
  model: string;
  /** Size of the developed photo, already turned upright. */
  width: number;
  height: number;
  /** The camera's own JPEG preview, when the file has one. */
  preview: Blob | null;
  iso?: number;
  fuji?: { filmMode?: number; dynamicRange?: number; developmentDynamicRange?: number };
  /** The camera's white balance as a colour temperature, estimated (for Lightroom sidecars). */
  asShot?: number;
  /** How the sensor image is turned upright (LibRaw / dcraw flip: 0, 3, 5 or 6) and its size before that. */
  flip: number;
  sensorWidth: number;
  sensorHeight: number;
}

/** A developed RAW file: 16-bit linear RGB (sRGB primaries, camera or auto white balance). */
export interface Developed {
  lin: Uint16Array;
  width: number;
  height: number;
  /** baseline exposure (see tone.ts autoScale) */
  scale: number;
  info: RawInfo;
}

/* ---------- the engine ---------- */

type Pending = { ok: (v: unknown) => void; bad: (e: Error) => void };

/** One LibRaw instance in its own worker (the protocol of libraw-wasm's client, kept tiny). */
class Engine {
  private w: Worker;
  private pending = new Map<number, Pending>();
  private id = 0;
  constructor() {
    this.w = new Worker("/raw/worker.js", { type: "module" });
    this.w.onmessage = ({ data }) => {
      const p = this.pending.get(data?.id);
      if (!p) return;
      this.pending.delete(data.id);
      if (data.error) p.bad(new Error(data.error));
      else p.ok(data.out);
    };
    this.w.onerror = (e) => {
      for (const p of this.pending.values()) p.bad(new Error(e.message || "The RAW engine stopped."));
      this.pending.clear();
    };
  }
  call<T>(fn: string, ...args: unknown[]): Promise<T> {
    const id = this.id++;
    const transfer = args.filter((a): a is Uint8Array => a instanceof Uint8Array).map((a) => a.buffer);
    return new Promise<T>((ok, bad) => {
      this.pending.set(id, { ok: ok as (v: unknown) => void, bad });
      this.w.postMessage({ id, fn, args }, transfer);
    });
  }
  dispose() {
    this.w.terminate();
    for (const p of this.pending.values()) p.bad(new Error("cancelled"));
    this.pending.clear();
  }
}

/** One RAW job at a time: each needs a lot of memory, and two at once can crash a phone's tab. */
let chain: Promise<unknown> = Promise.resolve();
function queued<T>(job: () => Promise<T>): Promise<T> {
  const run = chain.then(job, job);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

interface Meta {
  make?: string;
  model?: string;
  camera_make?: string;
  camera_model?: string;
  color_data?: { cam_mul?: number[]; cam_xyz?: number[][] };
  width: number;
  height: number;
  flip?: number;
  iso_speed?: number;
  thumb_format?: string;
  fuji?: { FilmMode?: number; DynamicRange?: number; DevelopmentDynamicRange?: number };
}

/**
 * The camera's white balance as a correlated colour temperature: the light the camera balanced
 * for is the camera colour 1 / cam_mul; cam_xyz takes it to XYZ, McCamy's formula to kelvin.
 * An estimate (Lightroom uses its own camera profiles), used only when the temperature changed.
 */
export function asShotKelvin(m: { color_data?: { cam_mul?: number[]; cam_xyz?: number[][] } }): number | undefined {
  const cm = m.color_data?.cam_mul, M = m.color_data?.cam_xyz;
  if (!cm || !M || cm.length < 3 || M.length < 3 || !cm[0] || !cm[1] || !cm[2]) return undefined;
  const c = [1 / cm[0], 1 / cm[1], 1 / cm[2]];
  const [a, b, d] = [M[0], M[1], M[2]];
  const det = a[0] * (b[1] * d[2] - b[2] * d[1]) - a[1] * (b[0] * d[2] - b[2] * d[0]) + a[2] * (b[0] * d[1] - b[1] * d[0]);
  if (!det) return undefined;
  // XYZ = M⁻¹ c (Cramer's rule)
  const solve = (k: number) => {
    const m3 = [a.slice(0, 3), b.slice(0, 3), d.slice(0, 3)].map((row, r) => row.map((x, j) => (j === k ? c[r] : x)));
    return (m3[0][0] * (m3[1][1] * m3[2][2] - m3[1][2] * m3[2][1]) - m3[0][1] * (m3[1][0] * m3[2][2] - m3[1][2] * m3[2][0]) + m3[0][2] * (m3[1][0] * m3[2][1] - m3[1][1] * m3[2][0])) / det;
  };
  const X = solve(0), Y = solve(1), Z = solve(2), S = X + Y + Z;
  if (!(S > 0)) return undefined;
  const x = X / S, y = Y / S, n = (x - 0.332) / (0.1858 - y);
  const k = 449 * n ** 3 + 3525 * n ** 2 + 6823.3 * n + 5520.33;
  return Number.isFinite(k) && k > 1500 && k < 50000 ? Math.round(k) : undefined;
}

const upright = (m: Meta) => (m.flip === 5 || m.flip === 6 ? [m.height, m.width] : [m.width, m.height]);

function toInfo(m: Meta, preview: Blob | null): RawInfo {
  const [width, height] = upright(m);
  return {
    make: (m.camera_make ?? m.make ?? "").trim(),
    model: (m.camera_model ?? m.model ?? "").trim(),
    asShot: asShotKelvin(m),
    width,
    height,
    preview,
    iso: m.iso_speed,
    fuji: m.fuji ? { filmMode: m.fuji.FilmMode, dynamicRange: m.fuji.DynamicRange, developmentDynamicRange: m.fuji.DevelopmentDynamicRange } : undefined,
    flip: m.flip ?? 0,
    sensorWidth: m.width,
    sensorHeight: m.height,
  };
}

const FAIL = "Couldn't develop this RAW file. Its camera or compression may not be supported yet: export a JPEG or TIFF from the camera's app instead.";

/** Camera, size and embedded preview, without developing (fast). */
export function rawInfo(file: Blob): Promise<RawInfo> {
  return queued(async () => {
    const e = new Engine();
    try {
      await e.call("open", new Uint8Array(await file.arrayBuffer()), {});
      const m = await e.call<Meta>("metadata", true);
      if (!m || !m.width) throw new Error(FAIL);
      let preview: Blob | null = null;
      try {
        const th = await e.call<{ data: Uint8Array; format: string }>("thumbnailData");
        // libraw-wasm reports the format as a number before its client maps it; JPEG starts with FF D8
        if (th?.data?.length && th.data[0] === 0xff && th.data[1] === 0xd8) preview = new Blob([th.data as Uint8Array<ArrayBuffer>], { type: "image/jpeg" });
      } catch {
        /* no preview */
      }
      return toInfo(m, preview);
    } catch {
      throw new Error(FAIL);
    } finally {
      e.dispose();
    }
  });
}

export type Detail = "preview" | "standard" | "best";

/**
 * Develop a RAW file into 16-bit linear RGB. "preview" is half size (fast); the others are full size.
 * No auto-brightness and no gamma: tone.ts does both with the headroom kept.
 */
export function develop(file: Blob, dev: RawDev, detail: Detail): Promise<Developed> {
  return queued(async () => {
    const e = new Engine();
    try {
      const settings = {
        halfSize: detail === "preview",
        useCameraWb: dev.wb === "camera",
        useAutoWb: dev.wb === "auto",
        highlight: dev.highlights === "recover" ? 2 : 0,
        userQual: detail === "best" ? 3 : detail === "standard" ? 1 : 3,
        outputColor: 1,
        outputBps: 16,
        noAutoBright: true,
        gamm: [1, 1],
      };
      await e.call("open", new Uint8Array(await file.arrayBuffer()), settings);
      const m = await e.call<Meta>("metadata", true);
      const img = await e.call<{ width: number; height: number; colors: number; bits: number; data: Uint16Array | Uint8Array }>("imageData");
      if (!img?.data?.length || img.bits !== 16) throw new Error(FAIL);
      const { width, height } = img;
      let lin = img.data instanceof Uint16Array ? img.data : new Uint16Array(img.data.buffer, img.data.byteOffset, img.data.byteLength >> 1);
      if (img.colors !== 3) {
        const out = new Uint16Array(width * height * 3);
        for (let i = 0, j = 0; j < out.length; i += img.colors, j += 3) {
          out[j] = lin[i];
          out[j + 1] = lin[i + 1];
          out[j + 2] = lin[i + 2];
        }
        lin = out;
      }
      return { lin, width, height, scale: autoScale(lin), info: toInfo(m, null) };
    } catch (err) {
      if (err instanceof Error && /memory|allocation|out of bounds/i.test(err.message)) throw new Error("This RAW file is too big for the memory this browser allows. Try a computer, or export a JPEG or TIFF first.");
      throw new Error(FAIL);
    } finally {
      e.dispose();
    }
  });
}

/* ---------- a small cache, so moving between preview and 100 % doesn't develop twice ---------- */

const cache = new WeakMap<Blob, Map<string, Promise<Developed>>>();
export function developCached(file: Blob, dev: RawDev, detail: Detail): Promise<Developed> {
  let m = cache.get(file);
  if (!m) cache.set(file, (m = new Map()));
  const key = `${rawKey(dev)}|${detail}`;
  let p = m.get(key);
  if (!p) {
    // keep at most two developments per file (a preview and one full size)
    if (m.size >= 2) m.delete(m.keys().next().value!);
    p = develop(file, dev, detail);
    p.catch(() => m!.delete(key));
    m.set(key, p);
  }
  return p;
}

/* ---------- part of the photo at full resolution (the 100 % loupe) ---------- */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where an upright box lies on the sensor, for LibRaw's crop box (applied before the flip).
 * dcraw's flip_index maps output (row, col) to the sensor: swap if flip & 4, then mirror rows if
 * flip & 2 and columns if flip & 1.
 */
export function sensorBox(b: Box, flip: number, W: number, H: number): Box {
  const swap = (flip & 4) !== 0;
  // in output terms the box spans columns [x, x+w) and rows [y, y+h); swapping turns columns into rows
  let rows: [number, number] = swap ? [b.x, b.x + b.w] : [b.y, b.y + b.h];
  let cols: [number, number] = swap ? [b.y, b.y + b.h] : [b.x, b.x + b.w];
  if (flip & 2) rows = [H - rows[1], H - rows[0]];
  if (flip & 1) cols = [W - cols[1], W - cols[0]];
  return { x: cols[0], y: rows[0], w: cols[1] - cols[0], h: rows[1] - rows[0] };
}

/**
 * Develop just one area of a RAW file at full resolution, as 16-bit linear RGB, upright.
 * `box` is in upright full-size pixels; it is widened to whole sensor-pattern cells (6 × 6 covers
 * both Bayer and X-Trans), so the result can start a few pixels earlier: see the returned box.
 */
export function developRegion(file: Blob, dev: RawDev, info: RawInfo, box: Box, detail: Exclude<Detail, "preview"> = "standard"): Promise<{ lin: Uint16Array; box: Box }> {
  return queued(async () => {
    const W = info.sensorWidth, H = info.sensorHeight;
    const s = sensorBox(box, info.flip, W, H);
    const x0 = Math.max(0, Math.floor(s.x / 6) * 6), y0 = Math.max(0, Math.floor(s.y / 6) * 6);
    const x1 = Math.min(W, Math.ceil((s.x + s.w) / 6) * 6), y1 = Math.min(H, Math.ceil((s.y + s.h) / 6) * 6);
    const e = new Engine();
    try {
      await e.call("open", new Uint8Array(await file.arrayBuffer()), {
        useCameraWb: dev.wb === "camera",
        useAutoWb: dev.wb === "auto",
        highlight: dev.highlights === "recover" ? 2 : 0,
        userQual: detail === "best" ? 3 : 1,
        outputColor: 1,
        outputBps: 16,
        noAutoBright: true,
        gamm: [1, 1],
        cropbox: [x0, y0, x1 - x0, y1 - y0],
      });
      const img = await e.call<{ width: number; height: number; colors: number; bits: number; data: Uint16Array | Uint8Array }>("imageData");
      if (!img?.data?.length || img.bits !== 16) throw new Error(FAIL);
      let lin = img.data instanceof Uint16Array ? img.data : new Uint16Array(img.data.buffer, img.data.byteOffset, img.data.byteLength >> 1);
      if (img.colors !== 3) {
        const out = new Uint16Array(img.width * img.height * 3);
        for (let i = 0, j = 0; j < out.length; i += img.colors, j += 3) {
          out[j] = lin[i];
          out[j + 1] = lin[i + 1];
          out[j + 2] = lin[i + 2];
        }
        lin = out;
      }
      // the sensor box back in upright coordinates (the inverse of sensorBox: it's its own inverse for these flips)
      const back = unflipBox({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, info.flip, W, H);
      return { lin, box: { ...back, w: img.width, h: img.height } };
    } catch (err) {
      if (err instanceof Error && /memory|allocation|out of bounds/i.test(err.message)) throw new Error("This RAW file is too big for the memory this browser allows. Try a computer, or export a JPEG or TIFF first.");
      throw new Error(FAIL);
    } finally {
      e.dispose();
    }
  });
}

/** An area on the sensor, in upright coordinates (the reverse of sensorBox). */
export function unflipBox(s: Box, flip: number, W: number, H: number): Box {
  let cols: [number, number] = [s.x, s.x + s.w], rows: [number, number] = [s.y, s.y + s.h];
  if (flip & 1) cols = [W - cols[1], W - cols[0]];
  if (flip & 2) rows = [H - rows[1], H - rows[0]];
  return flip & 4 ? { x: rows[0], y: cols[0], w: rows[1] - rows[0], h: cols[1] - cols[0] } : { x: cols[0], y: rows[0], w: cols[1] - cols[0], h: rows[1] - rows[0] };
}
