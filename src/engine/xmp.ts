/**
 * LUT -> Lightroom / Camera Raw profile (.xmp, a "Look" profile carrying an RGB table).
 *
 * This is the file Camera Raw's own "Create Profile > Color Lookup Table" writes, so the profile
 * installs straight into Lightroom Classic, Lightroom and Camera Raw with no Photoshop step.
 * Format as implemented by XMPconverter (Michele Renzullo, MIT, github.com/michelerenzullo/XMPconverter):
 *   binary  = u32[4] {1, 1, 3, n}                    type, version, dimensions, divisions (n <= 32)
 *           + n^3 x u16[3] (R outer, B inner)         value*65535 minus the identity ramp, wrapping
 *           + u32[3] {primaries, gamma, gamut}        {0, 1, 0} = sRGB primaries, sRGB gamma, clip
 *           + f64[2] {min, max}                       amount slider range, 0 .. 2 (0–200 %)
 *   stored  = base85( u32 length + zlib(binary) )    Adobe's alphabet, little-endian words
 *   name    = MD5(binary), uppercase hex             referenced as crs:RGBTable and crs:Table_<md5>
 */
import { unzlibSync, zlibSync } from "fflate";

const MAX_DIVISIONS = 32; // Camera Raw's limit

/* ------------------------------- MD5 ------------------------------------ */

const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

/** MD5 as uppercase hex (Web Crypto has no MD5; the profile format needs it). */
export function md5(bytes: Uint8Array): string {
  const len = bytes.length;
  const padded = new Uint8Array(((len + 8) >> 6) * 64 + 64);
  padded.set(bytes);
  padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, (len * 8) >>> 0, true);
  dv.setUint32(padded.length - 4, Math.floor((len * 8) / 2 ** 32), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + ((F << S[i]) | (F >>> (32 - S[i])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  let hex = "";
  for (const w of [a0, b0, c0, d0]) for (let j = 0; j < 4; j++) hex += ((w >>> (j * 8)) & 255).toString(16).padStart(2, "0");
  return hex.toUpperCase();
}

/* ----------------------------- base 85 ---------------------------------- */

const B85 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?`'|()[]{}@%$#";

/** Adobe's base 85: little-endian 32-bit words, least significant digit first; n trailing bytes -> n+1 digits. */
export function base85(bytes: Uint8Array): string {
  const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
  padded.set(bytes);
  const dv = new DataView(padded.buffer);
  let out = "";
  let left = bytes.length;
  for (let i = 0; left > 0; i += 4) {
    let x = dv.getUint32(i, true);
    for (let j = 0; j < 5; j++, x = Math.floor(x / 85)) {
      out += B85[x % 85];
      if (j > 0 && --left === 0) break;
    }
  }
  return out;
}

export function unbase85(s: string): Uint8Array {
  const out: number[] = [];
  let value = 0, count = 0, mul = 1;
  for (const ch of s) {
    const d = B85.indexOf(ch);
    if (d < 0) continue;
    value += d * mul;
    mul *= 85;
    if (++count === 5) {
      out.push(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255);
      value = 0; count = 0; mul = 1;
    }
  }
  for (let i = 0; i < count - 1; i++) out.push((value >>> (i * 8)) & 255);
  return Uint8Array.from(out);
}

/* --------------------------- the RGB table ------------------------------ */

/** Trilinear resample of an n^3 LUT ([r][g][b][c]) to m points per side. */
export function resampleLinear(lut: ArrayLike<number>, n: number, m: number): Float64Array {
  const out = new Float64Array(m ** 3 * 3);
  const at = (r: number, g: number, b: number, c: number) => lut[((r * n + g) * n + b) * 3 + c];
  for (let r = 0; r < m; r++)
    for (let g = 0; g < m; g++)
      for (let b = 0; b < m; b++) {
        const pr = (r * (n - 1)) / (m - 1), pg = (g * (n - 1)) / (m - 1), pb = (b * (n - 1)) / (m - 1);
        const r0 = Math.min(Math.floor(pr), n - 2), g0 = Math.min(Math.floor(pg), n - 2), b0 = Math.min(Math.floor(pb), n - 2);
        const fr = pr - r0, fg = pg - g0, fb = pb - b0;
        for (let c = 0; c < 3; c++) {
          const c00 = at(r0, g0, b0, c) * (1 - fr) + at(r0 + 1, g0, b0, c) * fr;
          const c10 = at(r0, g0 + 1, b0, c) * (1 - fr) + at(r0 + 1, g0 + 1, b0, c) * fr;
          const c01 = at(r0, g0, b0 + 1, c) * (1 - fr) + at(r0 + 1, g0, b0 + 1, c) * fr;
          const c11 = at(r0, g0 + 1, b0 + 1, c) * (1 - fr) + at(r0 + 1, g0 + 1, b0 + 1, c) * fr;
          out[((r * m + g) * m + b) * 3 + c] = (c00 * (1 - fg) + c10 * fg) * (1 - fb) + (c01 * (1 - fg) + c11 * fg) * fb;
        }
      }
  return out;
}

const roundHalfAway = (x: number) => (x >= 0 ? Math.floor(x + 0.5) : Math.ceil(x - 0.5));

/** The uncompressed RGB-table block. */
export function rgbTableBlock(lut: ArrayLike<number>, n: number): Uint8Array {
  const buf = new ArrayBuffer(16 + n ** 3 * 6 + 28);
  const dv = new DataView(buf);
  [1, 1, 3, n].forEach((v, i) => dv.setUint32(i * 4, v, true));
  const ramp = Array.from({ length: n }, (_, i) => Math.floor((i * 0xffff + (n >> 1)) / (n - 1)));
  for (let r = 0; r < n; r++)
    for (let g = 0; g < n; g++)
      for (let b = 0; b < n; b++) {
        const i = (r * n + g) * n + b;
        const o = 16 + i * 6;
        const idx = [r, g, b];
        for (let c = 0; c < 3; c++) {
          const v = roundHalfAway(Math.min(1, Math.max(0, lut[i * 3 + c])) * 65535);
          dv.setUint16(o + c * 2, (v - ramp[idx[c]]) & 0xffff, true);
        }
      }
  const t = 16 + n ** 3 * 6;
  dv.setUint32(t, 0, true); // primaries: sRGB
  dv.setUint32(t + 4, 1, true); // gamma: sRGB
  dv.setUint32(t + 8, 0, true); // gamut: clip
  dv.setFloat64(t + 12, 0, true); // amount slider minimum (0 %)
  dv.setFloat64(t + 20, 2, true); // amount slider maximum (200 %)
  return new Uint8Array(buf);
}

/** Decode a profile's table back to an n^3 LUT ([r][g][b][c]); used to check what we write. */
export function readRgbTable(xmp: string): { lut: Float64Array; n: number } {
  const m = xmp.match(/crs:Table_[0-9A-F]+="([^"]+)"/);
  if (!m) throw new Error("No RGB table in this profile.");
  const raw = unbase85(m[1]);
  const len = new DataView(raw.buffer).getUint32(0, true);
  return decodeBlock(raw.subarray(4), len);
}
function decodeBlock(z: Uint8Array, len: number) {
  const block = unzlibSync(z);
  if (block.length !== len) throw new Error("Profile table is damaged.");
  const dv = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const n = dv.getUint32(12, true);
  const ramp = Array.from({ length: n }, (_, i) => Math.floor((i * 0xffff + (n >> 1)) / (n - 1)));
  const lut = new Float64Array(n ** 3 * 3);
  for (let r = 0; r < n; r++)
    for (let g = 0; g < n; g++)
      for (let b = 0; b < n; b++) {
        const i = (r * n + g) * n + b;
        const idx = [r, g, b];
        for (let c = 0; c < 3; c++) lut[i * 3 + c] = ((dv.getUint16(16 + i * 6 + c * 2, true) + ramp[idx[c]]) & 0xffff) / 65535;
      }
  return { lut, n };
}

/* ---------------------------- the profile ------------------------------- */

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A Lightroom / Camera Raw look profile from an n^3 LUT. `uuidSeed` makes the profile's ID stable
 * for the same LUT and name (Lightroom treats a new ID as a new profile).
 */
export function writeLookProfile(lut: ArrayLike<number>, n: number, name: string, group = "RAWDaddy"): string {
  let table: ArrayLike<number> = lut;
  let size = n;
  if (n > MAX_DIVISIONS) {
    table = resampleLinear(lut, n, MAX_DIVISIONS);
    size = MAX_DIVISIONS;
  }
  const block = rgbTableBlock(table, size);
  const hash = md5(block);
  const z = zlibSync(block, { level: 6 });
  const stored = new Uint8Array(4 + z.length);
  new DataView(stored.buffer).setUint32(0, block.length, true);
  stored.set(z, 4);
  const uuid = md5(new TextEncoder().encode(hash + "|" + name + "|" + group));
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 7.0-c000 1.000000, 0000/00/00-00:00:00        ">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   crs:PresetType="Look"
   crs:Cluster=""
   crs:UUID="${uuid}"
   crs:SupportsAmount="True"
   crs:SupportsColor="True"
   crs:SupportsMonochrome="True"
   crs:SupportsHighDynamicRange="True"
   crs:SupportsNormalDynamicRange="True"
   crs:SupportsSceneReferred="True"
   crs:SupportsOutputReferred="True"
   crs:RequiresRGBTables="False"
   crs:CameraModelRestriction=""
   crs:Copyright=""
   crs:ContactInfo=""
   crs:Version="14.3"
   crs:ProcessVersion="11.0"
   crs:ConvertToGrayscale="False"
   crs:RGBTable="${hash}"
   crs:Table_${hash}="${base85(stored)}"
   crs:HasSettings="True">
   <crs:Name>
    <rdf:Alt>
     <rdf:li xml:lang="x-default">${xmlEsc(name)}</rdf:li>
    </rdf:Alt>
   </crs:Name>
   <crs:ShortName>
    <rdf:Alt>
     <rdf:li xml:lang="x-default"/>
    </rdf:Alt>
   </crs:ShortName>
   <crs:SortName>
    <rdf:Alt>
     <rdf:li xml:lang="x-default"/>
    </rdf:Alt>
   </crs:SortName>
   <crs:Group>
    <rdf:Alt>
     <rdf:li xml:lang="x-default">${xmlEsc(group)}</rdf:li>
    </rdf:Alt>
   </crs:Group>
   <crs:Description>
    <rdf:Alt>
     <rdf:li xml:lang="x-default"/>
    </rdf:Alt>
   </crs:Description>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
`;
}
