/**
 * Remembering the Adobe Standard folder between visits.
 *
 * Browsers with the File System Access API (Chrome, Edge, Opera on a computer) can keep a folder
 * handle in IndexedDB. Next time, the page asks once for permission again (one click) instead of
 * making people dig through /Library or ProgramData. Safari and Firefox don't have it; they fall
 * back to the ordinary folder picker. Nothing is uploaded either way: the handle only lets this
 * page read the folder on this device.
 */
import { del, get, set } from "idb-keyval";

const KEY = "rd.stdDir";

type Perm = "granted" | "denied" | "prompt";
type DirHandle = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: "read" }) => Promise<Perm>;
  requestPermission?: (o: { mode: "read" }) => Promise<Perm>;
  values?: () => AsyncIterable<FileSystemHandle>;
};
type Picker = (o: { id?: string; mode?: "read"; startIn?: string }) => Promise<DirHandle>;

export const canRemember = (): boolean =>
  typeof window !== "undefined" && typeof (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker === "function";

/** The .dcp files directly in a folder (Adobe Standard keeps them flat). */
async function dcpsIn(dir: DirHandle): Promise<File[]> {
  const out: File[] = [];
  if (!dir.values) return out;
  for await (const h of dir.values()) {
    if (h.kind === "file" && /\.dcp$/i.test(h.name)) out.push(await (h as FileSystemFileHandle).getFile());
  }
  return out;
}

export type PickResult = { name: string; files: File[] } | { error: "cancelled" | "blocked" | "failed"; message?: string };

/** Ask for the folder, remember it, return its profiles. */
export async function pickStdFolder(): Promise<PickResult> {
  try {
    const dir = await (window as unknown as { showDirectoryPicker: Picker }).showDirectoryPicker({ id: "adobe-standard", mode: "read" });
    const files = await dcpsIn(dir);
    try {
      await set(KEY, dir);
    } catch {
      /* private window: works now, just isn't remembered */
    }
    return { name: dir.name, files };
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return { error: "cancelled" };
    // Chrome refuses some system folders outright ("contains system files")
    if (e instanceof DOMException && (e.name === "SecurityError" || e.name === "NotAllowedError")) return { error: "blocked", message: e.message };
    return { error: "failed", message: e instanceof Error ? e.message : String(e) };
  }
}

export interface Remembered {
  name: string;
  /** "granted": can be read now; "prompt": needs one click to allow again */
  state: "granted" | "prompt";
}

/** The folder picked on an earlier visit, if any and if it still exists. */
export async function rememberedStdFolder(): Promise<Remembered | null> {
  if (!canRemember()) return null;
  try {
    const dir = (await get(KEY)) as DirHandle | undefined;
    if (!dir) return null;
    const state = (await dir.queryPermission?.({ mode: "read" })) ?? "prompt";
    if (state === "denied") return null;
    return { name: dir.name, state };
  } catch {
    return null;
  }
}

/** Read the remembered folder, asking for permission if needed. Call it straight from a click. */
export async function openRememberedStdFolder(): Promise<PickResult> {
  try {
    const dir = (await get(KEY)) as DirHandle | undefined;
    if (!dir) return { error: "failed", message: "No folder remembered." };
    let state = (await dir.queryPermission?.({ mode: "read" })) ?? "prompt";
    if (state !== "granted") state = (await dir.requestPermission?.({ mode: "read" })) ?? "denied";
    if (state !== "granted") return { error: "cancelled" };
    return { name: dir.name, files: await dcpsIn(dir) };
  } catch (e) {
    // the folder moved or was deleted: forget it
    await forgetStdFolder();
    return { error: "failed", message: e instanceof Error ? e.message : String(e) };
  }
}

export async function forgetStdFolder(): Promise<void> {
  try {
    await del(KEY);
  } catch {
    /* nothing to forget */
  }
}
