/**
 * The camera's own settings, read from a Fujifilm photo: a JPEG or HEIF straight out of the camera,
 * or a RAF (whose embedded JPEG carries the same EXIF). Fujifilm stores them in its maker note; the
 * tag numbers and value tables follow ExifTool's FujiFilm module (Phil Harvey, documentation of the
 * format, no code used).
 *
 * Nothing leaves the device: the file's first megabytes are read here and the pixels aren't touched.
 */
import type { Recipe } from "./recipe";

const SAT_MONO: Record<number, string> = {
  0x300: "monochrome", 0x301: "monochrome-r", 0x302: "monochrome-ye", 0x303: "monochrome-g", 0x310: "sepia",
  0x500: "acros", 0x501: "acros-r", 0x502: "acros-ye", 0x503: "acros-g",
};
const SAT_COLOR: Record<number, number> = { 0x0: 0, 0x80: 1, 0x100: 2, 0xc0: 3, 0xe0: 4, 0x180: -1, 0x200: -2, 0x400: -2, 0x4c0: -3, 0x4e0: -4 };
const FILM: Record<number, string> = {
  0x000: "provia", 0x120: "astia", 0x200: "velvia", 0x400: "velvia", 0x500: "pro-neg-std", 0x501: "pro-neg-hi",
  0x600: "classic-chrome", 0x700: "eterna", 0x800: "classic-neg", 0x900: "bleach-bypass", 0xa00: "nostalgic-neg", 0xb00: "reala-ace",
};
const SHARP: Record<number, number> = { 0x0: -4, 0x1: -3, 0x2: -2, 0x82: -1, 0x3: 0, 0x84: 1, 0x4: 2, 0x5: 3, 0x6: 4 };
const NR: Record<number, number> = { 0x2e0: -4, 0x2c0: -3, 0x200: -2, 0x280: -1, 0x0: 0, 0x180: 1, 0x100: 2, 0x1c0: 3, 0x1e0: 4 };
const WB: Record<number, string> = {
  0x0: "auto", 0x1: "auto-white", 0x2: "auto-ambience", 0x100: "daylight", 0x200: "shade",
  0x300: "fluorescent-1", 0x301: "fluorescent-2", 0x302: "fluorescent-3", 0x400: "incandescent", 0x600: "underwater",
  0xf00: "custom", 0xf01: "custom", 0xf02: "custom", 0xf03: "custom", 0xf04: "custom", 0xff0: "kelvin",
};
const OWS = (v: number) => (v >= 48 ? "strong" : v > 0 ? "weak" : "off");

export class NotFujiError extends Error {}

type Reader = { u16: (o: number) => number; u32: (o: number) => number; i32: (o: number) => number };
const reader = (b: DataView, le: boolean): Reader => ({ u16: (o) => b.getUint16(o, le), u32: (o) => b.getUint32(o, le), i32: (o) => b.getInt32(o, le) });

/** IFD entries as tag → [type, count, offset of the value field]. */
function ifd(r: Reader, at: number, len: number): Map<number, [number, number, number]> {
  const out = new Map<number, [number, number, number]>();
  if (at + 2 > len) return out;
  const n = r.u16(at);
  for (let i = 0; i < n && at + 2 + i * 12 + 12 <= len; i++) {
    const e = at + 2 + i * 12;
    out.set(r.u16(e), [r.u16(e + 2), r.u32(e + 4), e + 8]);
  }
  return out;
}
const SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8 };

/** Where the EXIF (TIFF) block starts inside a JPEG, RAF or HEIF, or -1. */
function findTiff(b: Uint8Array): number {
  const s = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
  let base = 0;
  if (s(0, 15) === "FUJIFILMCCD-RAW") {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    base = v.getUint32(84, false); // the camera JPEG inside the RAF
    if (base <= 0 || base >= b.length) return -1;
  }
  if (b[base] === 0xff && b[base + 1] === 0xd8) {
    let o = base + 2;
    while (o + 4 < b.length && b[o] === 0xff) {
      const marker = b[o + 1], size = (b[o + 2] << 8) | b[o + 3];
      if (marker === 0xe1 && s(o + 4, 6) === "Exif\0\0") return o + 10;
      if (marker === 0xda) break;
      o += 2 + size;
    }
    return -1;
  }
  // HEIF: look for the "Exif" item's TIFF header near the start
  const max = Math.min(b.length - 8, 4_000_000);
  for (let o = 0; o < max; o++) {
    if (b[o] === 0x45 && s(o, 6) === "Exif\0\0" && (s(o + 6, 2) === "II" || s(o + 6, 2) === "MM")) return o + 6;
  }
  return -1;
}

export interface CameraSettings {
  model: string;
  recipe: Partial<Recipe>;
  /** the recipe settings that were found */
  found: (keyof Recipe)[];
}

/** Read a Fujifilm photo's film simulation and image settings. Throws NotFujiError if there are none. */
export async function readCameraSettings(file: Blob): Promise<CameraSettings> {
  const b = new Uint8Array(await file.slice(0, 8 * 1024 * 1024).arrayBuffer());
  const t = findTiff(b);
  if (t < 0) throw new NotFujiError("no exif");
  const v = new DataView(b.buffer, b.byteOffset + t, b.byteLength - t);
  const len = v.byteLength;
  const le = v.getUint16(0) === 0x4949;
  const r = reader(v, le);
  const str = (e: [number, number, number] | undefined) => {
    if (!e) return "";
    const [type, count, at] = e;
    const off = SIZE[type] * count > 4 ? r.u32(at) : at;
    return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + off, Math.min(count, len - off))).replace(/\0.*$/, "").trim();
  };
  const ifd0 = ifd(r, r.u32(4), len);
  const model = str(ifd0.get(0x0110));
  const make = str(ifd0.get(0x010f));
  const exifAt = ifd0.get(0x8769);
  if (!exifAt || !/fuji/i.test(make)) throw new NotFujiError("not fujifilm");
  const exif = ifd(r, r.u32(exifAt[2]), len);
  const mn = exif.get(0x927c);
  if (!mn) throw new NotFujiError("no maker note");
  const mnAt = mn[1] > 4 ? r.u32(mn[2]) : mn[2];
  if (String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + mnAt, 8)) !== "FUJIFILM") throw new NotFujiError("no fujifilm maker note");
  // the maker note is always little-endian, with offsets from its own start
  const m = new DataView(v.buffer, v.byteOffset + mnAt, len - mnAt);
  const mr = reader(m, true);
  const tags = ifd(mr, mr.u32(8), m.byteLength);
  const val = (tag: number): number | undefined => {
    const e = tags.get(tag);
    if (!e) return undefined;
    const [type, count, at] = e;
    if (type === 3) return mr.u16(at);
    if (type === 4) return mr.u32(at);
    if (type === 9) return mr.i32(at);
    if (type === 1 || type === 7) return m.getUint8(at);
    if (type === 6) return m.getInt8(at);
    if (type === 8) return m.getInt16(at, true);
    return count ? mr.u32(at) : undefined;
  };
  const pair = (tag: number): [number, number] | undefined => {
    const e = tags.get(tag);
    if (!e || e[1] < 2) return undefined;
    const off = mr.u32(e[2]);
    return [m.getInt32(off, true), m.getInt32(off + 4, true)];
  };

  const out: Partial<Recipe> = { camera: model.replace(/^FUJIFILM\s+/i, "") };
  const found: (keyof Recipe)[] = [];
  const put = <K extends keyof Recipe>(k: K, v: Recipe[K] | undefined) => {
    if (v === undefined) return;
    out[k] = v;
    found.push(k);
  };

  const sat = val(0x1003), film = val(0x1401);
  if (sat !== undefined && SAT_MONO[sat]) put("filmSim", SAT_MONO[sat]);
  else {
    if (film !== undefined && FILM[film]) put("filmSim", FILM[film]);
    if (sat !== undefined && SAT_COLOR[sat] !== undefined) put("color", SAT_COLOR[sat]);
  }
  const bw = tags.get(0x1049), mg = tags.get(0x104b);
  if (bw && SAT_MONO[sat ?? -1]) put("monoWC", m.getInt8(bw[2]));
  // ExifTool: positive is green; the camera's MG scale counts magenta as positive
  if (mg && SAT_MONO[sat ?? -1]) put("monoMG", -m.getInt8(mg[2]) || 0);

  const hl = val(0x1041), sh = val(0x1040);
  if (hl !== undefined) put("highlight", -(hl | 0) / 16 || 0);
  if (sh !== undefined) put("shadow", -(sh | 0) / 16 || 0);
  const sharp = val(0x1001);
  if (sharp !== undefined && SHARP[sharp] !== undefined) put("sharpness", SHARP[sharp]);
  const nr = val(0x100e);
  if (nr !== undefined && NR[nr] !== undefined) put("noiseReduction", NR[nr]);
  const clarity = val(0x100f);
  if (clarity !== undefined) put("clarity", Math.round((clarity | 0) / 1000));

  const wb = val(0x1002);
  if (wb !== undefined && WB[wb]) {
    put("whiteBalance", WB[wb]);
    const kv = val(0x1005);
    if (WB[wb] === "kelvin" && kv) put("kelvin", kv);
  }
  const shift = pair(0x100a);
  if (shift) {
    const div = Math.abs(shift[0]) >= 20 || Math.abs(shift[1]) >= 20 ? 20 : 1;
    put("wbShiftRed", Math.round(shift[0] / div));
    put("wbShiftBlue", Math.round(shift[1] / div));
  }

  const grain = val(0x1047), gsize = val(0x104c);
  if (grain !== undefined) {
    put("grainEffect", OWS(grain));
    if (grain === 16 || grain === 48) put("grainSize", "small");
    else if (gsize === 16 || gsize === 32) put("grainSize", gsize === 32 ? "large" : "small");
  }
  const cce = val(0x1048), ccb = val(0x104e);
  if (cce !== undefined) put("colorChromeEffect", OWS(cce));
  if (ccb !== undefined) put("colorChromeFxBlue", OWS(ccb));

  const drs = val(0x1402), ddr = val(0x1403);
  if (drs === 0) put("dynamicRange", "auto");
  else if (ddr) put("dynamicRange", ddr >= 400 ? "dr400" : ddr >= 200 ? "dr200" : "dr100");
  const drp = val(0x1443);
  if (drp === undefined) {
    if (tags.size) put("dRangePriority", "off");
  } else if (drp === 0) put("dRangePriority", "auto");
  else put("dRangePriority", val(0x1445) === 2 ? "strong" : "weak");

  // exposure compensation, as recipes write it
  const ev = exif.get(0x9204);
  if (ev) {
    const off = r.u32(ev[2]);
    const num = v.getInt32(off, le), den = v.getInt32(off + 4, le);
    if (den) {
      const x = num / den;
      const thirds = Math.round(x * 3);
      const whole = Math.trunc(thirds / 3), rest = Math.abs(thirds % 3);
      const s = thirds === 0 ? "0" : `${x > 0 ? "+" : "−"}${Math.abs(whole) ? Math.abs(whole) : ""}${Math.abs(whole) && rest ? " " : ""}${rest ? `${rest}/3` : ""}`;
      put("exposureComp", s);
    }
  }
  if (!found.includes("filmSim")) throw new NotFujiError("no film simulation");
  return { model: out.camera ?? "", recipe: out, found };
}
