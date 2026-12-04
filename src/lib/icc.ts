/**
 * Find the name of the colour profile embedded in a JPEG or PNG, so we can tell the user
 * "converted from Display P3". The conversion itself is done by the browser when it decodes.
 */

async function inflate(data: Uint8Array): Promise<Uint8Array | null> {
  try {
    const ds = new DecompressionStream("deflate");
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

function iccFromJpeg(b: Uint8Array): Uint8Array | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const parts: { seq: number; data: Uint8Array }[] = [];
  let i = 2;
  while (i + 4 < b.length) {
    if (b[i] !== 0xff) break;
    const marker = b[i + 1];
    if (marker === 0xda || marker === 0xd9) break; // start of scan / end
    const len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xe2 && String.fromCharCode(...b.subarray(i + 4, i + 15)) === "ICC_PROFILE") {
      parts.push({ seq: b[i + 16], data: b.subarray(i + 18, i + 2 + len) });
    }
    i += 2 + len;
  }
  if (!parts.length) return null;
  parts.sort((x, y) => x.seq - y.seq);
  const total = parts.reduce((n, p) => n + p.data.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p.data, o);
    o += p.data.length;
  }
  return out;
}

async function iccFromPng(b: Uint8Array): Promise<Uint8Array | null> {
  if (b[0] !== 0x89 || b[1] !== 0x50) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 8;
  while (i + 8 < b.length) {
    const len = dv.getUint32(i);
    const type = String.fromCharCode(...b.subarray(i + 4, i + 8));
    if (type === "iCCP") {
      const body = b.subarray(i + 8, i + 8 + len);
      const nul = body.indexOf(0);
      return inflate(body.subarray(nul + 2));
    }
    if (type === "IDAT" || type === "IEND") return null;
    i += 12 + len;
  }
  return null;
}

function describe(icc: Uint8Array): string | null {
  const dv = new DataView(icc.buffer, icc.byteOffset, icc.byteLength);
  if (icc.length < 132) return null;
  const count = dv.getUint32(128);
  for (let t = 0; t < count; t++) {
    const base = 132 + t * 12;
    if (base + 12 > icc.length) break;
    const sig = String.fromCharCode(...icc.subarray(base, base + 4));
    if (sig !== "desc") continue;
    const off = dv.getUint32(base + 4);
    const type = String.fromCharCode(...icc.subarray(off, off + 4));
    if (type === "desc") {
      const n = dv.getUint32(off + 8);
      return String.fromCharCode(...icc.subarray(off + 12, off + 12 + n)).replace(/\0+$/, "").trim();
    }
    if (type === "mluc") {
      const len = dv.getUint32(off + 20);
      const at = off + dv.getUint32(off + 24);
      let s = "";
      for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(dv.getUint16(at + k));
      return s.replace(/\0+$/, "").trim();
    }
  }
  return null;
}

/** Profile description, or null when the image is untagged or we can't tell. */
export async function embeddedProfileName(buf: ArrayBuffer): Promise<string | null> {
  const b = new Uint8Array(buf);
  try {
    const icc = iccFromJpeg(b) ?? (await iccFromPng(b));
    return icc ? describe(icc) : null;
  } catch {
    return null;
  }
}

export function isSrgbName(name: string): boolean {
  return name.toLowerCase().replace(/\s/g, "").includes("srgb");
}
