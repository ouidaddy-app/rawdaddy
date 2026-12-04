/**
 * Minimal DCP (DNG Camera Profile) reader and writer.
 * Port of Extra Sauce's app/dcp.py and converter.py's file writing (https://github.com/wrkxflw/extra-sauce, GPL-3.0).
 * A DCP is a little TIFF-style file: "IIRC", an offset, then one directory of tagged entries.
 */

export const TAGS: Record<number, string> = {
  50708: "UniqueCameraModel", 50721: "ColorMatrix1", 50722: "ColorMatrix2",
  50778: "CalibrationIlluminant1", 50779: "CalibrationIlluminant2",
  50936: "ProfileName", 50937: "HueSatMapDims", 50938: "HueSatMapData1",
  50939: "HueSatMapData2", 50940: "ProfileToneCurve", 50941: "ProfileEmbedPolicy",
  50942: "ProfileCopyright", 50964: "ForwardMatrix1", 50965: "ForwardMatrix2",
  50981: "LookTableDims", 50982: "LookTableData", 51107: "HueSatMapEncoding",
  51108: "LookTableEncoding", 51109: "BaselineExposureOffset", 51110: "DefaultBlackRender",
  52552: "ProfileGroupName",
};
const SIZES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
// text tags; non-ASCII names (e.g. "400H⁺¹") are stored as UTF-8, often as BYTE rather than ASCII
const TEXT = new Set([50708, 50936, 50942, 52552]);

export const BYTE = 1, ASCII = 2, LONG = 4, SRATIONAL = 10, FLOAT = 11;

/** One raw directory entry: type, count and the value bytes exactly as stored. */
export interface RawEntry {
  type: number;
  count: number;
  data: Uint8Array;
}
export type RawEntries = Map<number, RawEntry>;
export type DcpValue = string | number | Float64Array;
export type DcpInfo = Record<string, DcpValue>;

export class DcpError extends Error {}

function decodeText(raw: Uint8Array): string {
  const end = raw.indexOf(0);
  const bytes = end >= 0 ? raw.subarray(0, end) : raw;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("latin1").decode(bytes);
  }
}

export function readEntries(buf: ArrayBuffer | Uint8Array): RawEntries {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x49 || b[2] !== 0x52 || b[3] !== 0x43) {
    throw new DcpError("This isn't a DCP camera profile.");
  }
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const off = dv.getUint32(4, true);
  if (off + 2 > b.length) throw new DcpError("This DCP file is damaged.");
  const n = dv.getUint16(off, true);
  const out: RawEntries = new Map();
  for (let i = 0; i < n; i++) {
    const at = off + 2 + 12 * i;
    if (at + 12 > b.length) throw new DcpError("This DCP file is damaged.");
    const tag = dv.getUint16(at, true);
    const type = dv.getUint16(at + 2, true);
    const count = dv.getUint32(at + 4, true);
    const unit = SIZES[type];
    if (!unit) throw new DcpError("This DCP file uses a data type it shouldn't.");
    const size = unit * count;
    const p = size <= 4 ? at + 8 : dv.getUint32(at + 8, true);
    if (p + size > b.length) throw new DcpError("This DCP file is damaged.");
    out.set(tag, { type, count, data: b.slice(p, p + size) });
  }
  return out;
}

function decodeEntry(tag: number, e: RawEntry): DcpValue {
  const { type, count, data } = e;
  if (type === 2 || ((type === 1 || type === 7) && TEXT.has(tag))) return decodeText(data);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let v: Float64Array;
  switch (type) {
    case 3:
      v = Float64Array.from({ length: count }, (_, i) => dv.getUint16(i * 2, true));
      break;
    case 4:
      v = Float64Array.from({ length: count }, (_, i) => dv.getUint32(i * 4, true));
      break;
    case 9:
      v = Float64Array.from({ length: count }, (_, i) => dv.getInt32(i * 4, true));
      break;
    case 5:
      v = Float64Array.from({ length: count }, (_, i) => dv.getUint32(i * 8, true) / dv.getUint32(i * 8 + 4, true));
      break;
    case 10:
      v = Float64Array.from({ length: count }, (_, i) => dv.getInt32(i * 8, true) / dv.getInt32(i * 8 + 4, true));
      break;
    case 11:
      v = Float64Array.from({ length: count }, (_, i) => dv.getFloat32(i * 4, true));
      break;
    case 12:
      v = Float64Array.from({ length: count }, (_, i) => dv.getFloat64(i * 8, true));
      break;
    default:
      v = Float64Array.from(data);
  }
  return v.length === 1 ? v[0] : v;
}

/** Decoded tags by name (unknown tags by number), like Extra Sauce's read_dcp. */
export function readDcp(buf: ArrayBuffer | Uint8Array): { info: DcpInfo; raw: RawEntries } {
  const raw = readEntries(buf);
  const info: DcpInfo = {};
  for (const [tag, e] of raw) info[TAGS[tag] ?? String(tag)] = decodeEntry(tag, e);
  return { info, raw };
}

export const num = (v: DcpValue | undefined): number | undefined => (typeof v === "number" ? v : undefined);
export const arr = (v: DcpValue | undefined): Float64Array | undefined =>
  v instanceof Float64Array ? v : typeof v === "number" ? Float64Array.of(v) : undefined;
export const str = (v: DcpValue | undefined): string | undefined => (typeof v === "string" ? v : undefined);

/* ---------- writing ---------- */

/** A text tag. Non-ASCII names go out as UTF-8 bytes, the way the originals store them. */
export function textEntry(s: string): RawEntry {
  // eslint-disable-next-line no-control-regex
  const ascii = /^[\x00-\x7f]*$/.test(s);
  const enc = new TextEncoder().encode(s);
  const data = new Uint8Array(enc.length + 1);
  data.set(enc);
  return { type: ascii ? ASCII : BYTE, count: data.length, data };
}

export function longEntry(...values: number[]): RawEntry {
  const data = new Uint8Array(values.length * 4);
  const dv = new DataView(data.buffer);
  values.forEach((v, i) => dv.setUint32(i * 4, v, true));
  return { type: LONG, count: values.length, data };
}

export function floatEntry(values: ArrayLike<number>): RawEntry {
  const data = new Uint8Array(values.length * 4);
  const dv = new DataView(data.buffer);
  for (let i = 0; i < values.length; i++) dv.setFloat32(i * 4, values[i], true);
  return { type: FLOAT, count: values.length, data };
}

export function writeDcp(entries: RawEntries): Uint8Array {
  const tags = [...entries.keys()].sort((a, b) => a - b);
  const dataOff = 8 + 2 + 12 * tags.length + 4;
  const ifd: number[] = [];
  const blob: number[] = [];
  const u16 = (v: number) => ifd.push(v & 0xff, (v >> 8) & 0xff);
  const u32 = (arrOut: number[], v: number) => arrOut.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  u16(tags.length);
  for (const tag of tags) {
    const { type, count, data } = entries.get(tag)!;
    u16(tag);
    u16(type);
    u32(ifd, count);
    if (data.length <= 4) {
      for (let i = 0; i < 4; i++) ifd.push(data[i] ?? 0);
    } else {
      if ((dataOff + blob.length) % 2) blob.push(0);
      u32(ifd, dataOff + blob.length);
      for (let i = 0; i < data.length; i++) blob.push(data[i]);
    }
  }
  u32(ifd, 0);
  const out = new Uint8Array(8 + ifd.length + blob.length);
  out.set([0x49, 0x49, 0x52, 0x43, 8, 0, 0, 0]);
  out.set(ifd, 8);
  out.set(blob, 8 + ifd.length);
  return out;
}
