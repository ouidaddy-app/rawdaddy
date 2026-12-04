/**
 * Batch edits: copy one photo's settings to others, apply a look to many, export many at once.
 * Everything runs one photo at a time on this device (RAW files need a lot of memory each).
 */
import { applyLook, effective, type Edit, type Look } from "../edit/model";
import { pasteInto, type PasteOptions } from "../edit/paste";
import { render, makeCanvas } from "../edit/renderClient";
import { extLut } from "../editor/thumbs";
import { maxSide } from "./applyClient";
import { photoCanvas } from "./decode";
import { zipFiles } from "./exportLut";
import { getPhoto, getProject, saveProject, type Project } from "./library";
import { safeFilename } from "./store";
import { DEFAULT_RAW } from "../raw/dev";
import { RAW_EXT } from "../raw/raw";
import { lutParamsForRaw, toneOf } from "../raw/tone";

/* ---------- the settings clipboard (this browser only) ---------- */

export interface Clip {
  edit: Edit;
  from: string;
  at: number;
}
const KEY = "rd.clip";
export function copySettings(edit: Edit, from: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ edit, from, at: Date.now() } satisfies Clip));
    window.dispatchEvent(new Event("rd-clip"));
  } catch {
    /* storage blocked: nothing to paste later */
  }
}
export function readClip(): Clip | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return c && c.edit && c.edit.params ? (c as Clip) : null;
  } catch {
    return null;
  }
}

export { pasteInto, type PasteOptions } from "../edit/paste";

/* ---------- running over many photos ---------- */

const isRaw = (p: Project) => RAW_EXT.test(p.fileName ?? "");
const rawOpts = (p: Project, e: Edit) => (isRaw(p) ? { dev: e.raw ?? DEFAULT_RAW, long: Math.max(p.width, p.height), tone: toneOf(effective(e)) } : undefined);
/** What the colour LUT gets: RAW photos had their tone applied from the 16-bit data already. */
const lutParams = (p: Project, e: Edit) => (isRaw(p) ? lutParamsForRaw(effective(e)) : effective(e));

/** A fresh thumbnail of a project's edit. */
async function thumbFor(p: Project, e: Edit): Promise<string> {
  const blob = await getPhoto(p.id);
  if (!blob) return p.thumb;
  const s = await photoCanvas(blob, 720, rawOpts(p, e), e.spots);
  const img = await render(s.canvas, s.width, s.height, lutParams(p, e), 360, 33, await extLut(e.lut), e.masks);
  const { c, ctx } = makeCanvas(img.width, img.height);
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/jpeg", 0.78);
}

/** Change each project's edit (one undo step each) and refresh its thumbnail. */
export async function editMany(ids: string[], change: (e: Edit, p: Project) => Edit, onStep: (done: number) => void): Promise<string[]> {
  const failed: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    const p = await getProject(ids[i]);
    if (p) {
      try {
        const next = change(p.edit, p);
        const history = [...p.history.slice(0, p.at + 1), next];
        await saveProject({ ...p, edit: next, history, at: history.length - 1, thumb: await thumbFor(p, next).catch(() => p.thumb) });
      } catch {
        failed.push(p.name);
      }
    }
    onStep(i + 1);
  }
  return failed;
}

export const pasteMany = (ids: string[], clip: Clip, opts: PasteOptions, onStep: (n: number) => void) => editMany(ids, (e) => pasteInto(e, clip.edit, opts), onStep);
export const lookMany = (ids: string[], look: Omit<Look, "amount">, onStep: (n: number) => void) => editMany(ids, (e) => applyLook(e, look, 1), onStep);

export interface ExportOptions {
  type: "image/jpeg" | "image/png" | "image/webp";
  quality: number;
  /** long side in pixels, or Infinity for full size */
  size: number;
}

/** Every project, finished and encoded, in one .zip. */
export async function exportMany(ids: string[], o: ExportOptions, onStep: (done: number) => void): Promise<{ zip: Blob; files: File[]; failed: string[] }> {
  const files: { filename: string; data: Uint8Array }[] = [];
  const failed: string[] = [];
  const ext = o.type === "image/png" ? "png" : o.type === "image/webp" ? "webp" : "jpg";
  const limit = Math.min(o.size, maxSide());
  for (let i = 0; i < ids.length; i++) {
    const p = await getProject(ids[i]);
    const blob = p && (await getPhoto(p.id));
    if (p && blob) {
      try {
        const s = await photoCanvas(blob, limit, rawOpts(p, p.edit), p.edit.spots);
        const img = await render(s.canvas, s.width, s.height, lutParams(p, p.edit), limit, 65, await extLut(p.edit.lut), p.edit.masks);
        const { c, ctx } = makeCanvas(img.width, img.height);
        ctx.putImageData(img, 0, 0);
        const out = await new Promise<Blob>((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error("encode"))), o.type, o.quality / 100));
        files.push({ filename: `${safeFilename(p.name)} (RAWDaddy).${ext}`, data: new Uint8Array(await out.arrayBuffer()) });
      } catch {
        failed.push(p.name);
      }
    }
    onStep(i + 1);
  }
  const mime = o.type;
  return { zip: zipFiles(files, 0), files: files.map((f) => new File([f.data as BlobPart], f.filename, { type: mime })), failed };
}

/** Lightroom sidecars (.xmp) for the RAW photos among these, in one .zip; others are skipped. */
export async function sidecarsMany(ids: string[], onStep: (done: number) => void): Promise<{ zip: Blob | null; failed: string[]; skipped: number }> {
  const { writeSidecar, sidecarName } = await import("../edit/lightroom");
  const { rawInfo } = await import("../raw/raw");
  const files: { filename: string; data: Uint8Array }[] = [];
  const failed: string[] = [];
  let skipped = 0;
  for (let i = 0; i < ids.length; i++) {
    const p = await getProject(ids[i]);
    if (p && !isRaw(p)) skipped++;
    else if (p) {
      try {
        const blob = await getPhoto(p.id);
        const info = blob ? await rawInfo(blob) : null;
        const { xmp } = writeSidecar({ edit: p.edit, params: effective(p.edit), width: info?.width || p.width, height: info?.height || p.height, cameraFlip: info?.flip, asShot: info?.asShot });
        files.push({ filename: sidecarName(p.fileName ?? p.name + ".raw"), data: new TextEncoder().encode(xmp) });
      } catch {
        failed.push(p.name);
      }
    }
    onStep(i + 1);
  }
  return { zip: files.length ? zipFiles(files, 6) : null, failed, skipped };
}
