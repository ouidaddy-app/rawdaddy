import { zipSync, strToU8 } from "fflate";
import { blendLut, parseCube, retitle, writeCube } from "../engine/lut";
import { safeFilename } from "./store";

export const pct = (s: number) => Math.round(s * 100);

/** Today's date on this device, as YYYY-MM-DD (for file names). */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The .cube text for a LUT at a given strength. Full strength returns the original text untouched. */
export function cubeAt(cube: string, name: string, strength: number, lut?: ArrayLike<number>, n?: number): string {
  if (strength >= 0.995) return retitle(cube, name);
  const src = lut && n ? { lut, n } : parseCube(cube);
  return writeCube(blendLut(src.lut, src.n, strength), src.n, `${name} (${pct(strength)}%)`);
}

export function cubeFilename(name: string, strength = 1): string {
  return `${safeFilename(name)}${strength < 0.995 ? ` ${pct(strength)}%` : ""}.cube`;
}

/** Zip several .cube files; repeated names get " (2)", " (3)"… */
export function zipCubes(files: { filename: string; text: string }[]): Blob {
  const used = new Map<string, number>();
  const entries: Record<string, Uint8Array> = {};
  for (const f of files) {
    const base = f.filename.replace(/\.cube$/i, "");
    const n = (used.get(base.toLowerCase()) ?? 0) + 1;
    used.set(base.toLowerCase(), n);
    entries[n === 1 ? `${base}.cube` : `${base} (${n}).cube`] = strToU8(f.text);
  }
  const data = zipSync(entries, { level: 6 });
  return new Blob([data as BlobPart], { type: "application/zip" });
}

/** Zip any files; repeated names get " (2)", " (3)"… */
export function zipFiles(files: { filename: string; data: Uint8Array }[], level: 0 | 6 = 6): Blob {
  const used = new Map<string, number>();
  const entries: Record<string, Uint8Array> = {};
  for (const f of files) {
    const dot = f.filename.lastIndexOf(".");
    const base = dot > 0 ? f.filename.slice(0, dot) : f.filename, ext = dot > 0 ? f.filename.slice(dot) : "";
    const n = (used.get(f.filename.toLowerCase()) ?? 0) + 1;
    used.set(f.filename.toLowerCase(), n);
    entries[n === 1 ? f.filename : `${base} (${n})${ext}`] = f.data;
  }
  return new Blob([zipSync(entries, { level }) as BlobPart], { type: "application/zip" });
}

/* ---------- sharing (phones) ---------- */

export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Whether the share sheet can take a file like this one. */
export function canShareFile(sample: File): boolean {
  try {
    return typeof navigator !== "undefined" && !!navigator.canShare && navigator.canShare({ files: [sample] });
  } catch {
    return false;
  }
}

/** Open the share sheet. Resolves false if the person closed it. Must run straight from a tap. */
export async function shareFiles(files: File[], title?: string): Promise<boolean> {
  try {
    await navigator.share({ files, title });
    return true;
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return false;
    throw e;
  }
}

export function cubeFile(text: string, filename: string): File {
  return new File([text], filename, { type: "text/plain" });
}

let cubeShareable: boolean | null = null;
export function canShareCubes(): boolean {
  if (cubeShareable === null) cubeShareable = canShareFile(cubeFile("TITLE \"x\"\n", "x.cube"));
  return cubeShareable;
}

/* ---------- every format ---------- */

export type LutFormat = "cube" | "xmp" | "3dl" | "hald";

export interface LutSource {
  cube: string;
  name: string;
  strength: number;
  lut?: ArrayLike<number>;
  n?: number;
}

/** The LUT at its chosen strength, as numbers. */
function lutAt(s: LutSource): { lut: ArrayLike<number>; n: number } {
  const src = s.lut && s.n ? { lut: s.lut, n: s.n } : parseCube(s.cube);
  return s.strength >= 0.995 ? src : { lut: blendLut(src.lut, src.n, s.strength), n: src.n };
}

const fileBase = (s: LutSource) => cubeFilename(s.name, s.strength).replace(/\.cube$/, "");

/** One LUT in one format, ready to download or zip. */
export async function exportLut(s: LutSource, format: LutFormat): Promise<{ filename: string; data: Uint8Array; type: string }> {
  const base = fileBase(s);
  if (format === "cube") {
    return { filename: `${base}.cube`, data: strToU8(cubeAt(s.cube, s.name, s.strength, s.lut, s.n)), type: "text/plain" };
  }
  const { lut, n } = lutAt(s);
  if (format === "xmp") {
    const { writeLookProfile } = await import("../engine/xmp");
    const name = s.strength >= 0.995 ? s.name : `${s.name} ${pct(s.strength)}%`;
    return { filename: `${base}.xmp`, data: strToU8(writeLookProfile(lut, n, name)), type: "application/rdf+xml" };
  }
  const { write3dl, haldPixels } = await import("../engine/formats");
  if (format === "3dl") return { filename: `${base}.3dl`, data: strToU8(write3dl(lut, n)), type: "text/plain" };
  const { rgba, size } = haldPixels(lut, n, 8);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d")!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, size, size), 0, 0);
  const blob = await new Promise<Blob>((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(new Error("PNG failed"))), "image/png"));
  return { filename: `${base} HALD.png`, data: new Uint8Array(await blob.arrayBuffer()), type: "image/png" };
}

/** Several LUTs in a zip, each as a .cube and a Lightroom profile. */
export async function zipLuts(list: LutSource[]): Promise<Blob> {
  const files: { filename: string; data: Uint8Array }[] = [];
  for (const s of list) for (const f of ["cube", "xmp"] as const) files.push(await exportLut(s, f));
  return zipFiles(files);
}
