/**
 * My Library: projects (photo + edit + history), presets and Fujifilm recipes, all in IndexedDB on
 * this device. Photos are kept as the original file, apart from the records, so listing projects
 * stays quick. Nothing here is ever uploaded.
 */
import { createStore, del, entries, get, set, clear, keys } from "idb-keyval";
import { useCallback, useEffect, useState } from "react";
import { strToU8, unzipSync, strFromU8 } from "fflate";
import { migrate, normalizePartial, type Edit, type EditParams, type Group } from "../edit/model";
import { normalizeRecipe, type Recipe } from "../fuji/recipe";
import { allLuts, saveLut, type SavedLut } from "./store";
import { zipFiles } from "./exportLut";
import type { ReportLine } from "../edit/xmpPreset";

/* ---------- records ---------- */

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  fileName: string;
  fileType: string;
  width: number;
  height: number;
  /** small JPEG data URL of the edited photo */
  thumb: string;
  edit: Edit;
  /** undo history (newest last) and where we are in it */
  history: Edit[];
  at: number;
}

export interface SavedPreset {
  id: string;
  name: string;
  values: Partial<EditParams>;
  groups: Group[];
  tags: string[];
  favourite: boolean;
  createdAt: number;
  updatedAt: number;
  source?: { kind: "xmp" | "lrtemplate" | "json" | "edit" | "builtin-copy"; file?: string; original?: string; report?: ReportLine[] };
}

export interface SavedRecipe {
  id: string;
  recipe: Recipe;
  tags: string[];
  favourite: boolean;
  createdAt: number;
  updatedAt: number;
  source?: { kind: "manual" | "text" | "screenshot" | "fp" | "json" | "ofr" | "share" | "starter"; file?: string };
}

const projects = createStore("rawdaddy-projects", "projects");
const photos = createStore("rawdaddy-photos", "photos");
const presets = createStore("rawdaddy-presets", "presets");
const recipes = createStore("rawdaddy-recipes", "recipes");

type Kind = "projects" | "presets" | "recipes";
const listeners: Record<Kind, Set<() => void>> = { projects: new Set(), presets: new Set(), recipes: new Set() };
const bump = (k: Kind) => listeners[k].forEach((l) => l());

function useList<T>(kind: Kind, load: () => Promise<T[]>): T[] | null {
  const [rows, setRows] = useState<T[] | null>(null);
  const refresh = useCallback(() => {
    load().then(setRows).catch(() => setRows([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    refresh();
    listeners[kind].add(refresh);
    return () => void listeners[kind].delete(refresh);
  }, [kind, refresh]);
  return rows;
}

const newest = <T extends { updatedAt: number }>(a: T[]) => a.sort((x, y) => y.updatedAt - x.updatedAt);

/* ---------- projects ---------- */

export async function allProjects(): Promise<Project[]> {
  return newest((await entries<string, Project>(projects)).map(([, p]) => ({ ...p, edit: migrate(p.edit), history: (p.history ?? []).map(migrate) })));
}
export const useProjects = () => useList("projects", allProjects);
export async function getProject(id: string): Promise<Project | undefined> {
  const p = await get<Project>(id, projects);
  return p ? { ...p, edit: migrate(p.edit), history: (p.history ?? []).map(migrate) } : undefined;
}
export const getPhoto = (id: string) => get<Blob>(id, photos);
export async function createProject(file: File, meta: { width: number; height: number; thumb: string; edit: Edit }): Promise<Project> {
  const now = Date.now();
  const p: Project = {
    id: crypto.randomUUID(),
    name: file.name.replace(/\.[^.]+$/, "") || "Photo",
    createdAt: now,
    updatedAt: now,
    fileName: file.name,
    fileType: file.type,
    width: meta.width,
    height: meta.height,
    thumb: meta.thumb,
    edit: meta.edit,
    history: [meta.edit],
    at: 0,
  };
  await set(p.id, file, photos);
  await set(p.id, p, projects);
  bump("projects");
  return p;
}
export async function saveProject(p: Project): Promise<void> {
  // keep the history bounded: 60 steps is plenty and stays small
  const extra = Math.max(0, p.history.length - 60);
  const q = extra ? { ...p, history: p.history.slice(extra), at: Math.max(0, p.at - extra) } : p;
  await set(q.id, { ...q, updatedAt: Date.now() }, projects);
  bump("projects");
}
export async function renameProject(id: string, name: string) {
  const p = await getProject(id);
  if (p) await saveProject({ ...p, name });
}
export async function deleteProject(id: string) {
  await del(id, projects);
  await del(id, photos);
  bump("projects");
}

/* ---------- presets ---------- */

export const PRESET_FORMAT = "rawdaddy-preset";
export async function allPresets(): Promise<SavedPreset[]> {
  return newest((await entries<string, SavedPreset>(presets)).map(([, p]) => ({ ...p, values: normalizePartial(p.values) })));
}
export const usePresets = () => useList("presets", allPresets);
export async function savePreset(p: Omit<SavedPreset, "createdAt" | "updatedAt"> & { createdAt?: number }): Promise<SavedPreset> {
  const now = Date.now();
  const row: SavedPreset = { ...p, createdAt: p.createdAt ?? now, updatedAt: now };
  await set(row.id, row, presets);
  bump("presets");
  return row;
}
export async function updatePreset(id: string, patch: Partial<SavedPreset>) {
  const p = await get<SavedPreset>(id, presets);
  if (p) await savePreset({ ...p, ...patch });
}
export async function deletePreset(id: string) {
  await del(id, presets);
  bump("presets");
}
export const presetFile = (p: Pick<SavedPreset, "name" | "values" | "groups" | "tags">) =>
  JSON.stringify({ format: PRESET_FORMAT, v: 1, name: p.name, groups: p.groups, tags: p.tags, values: p.values }, null, 2);

/* ---------- recipes ---------- */

export async function allRecipes(): Promise<SavedRecipe[]> {
  return newest((await entries<string, SavedRecipe>(recipes)).map(([, r]) => ({ ...r, recipe: normalizeRecipe(r.recipe) })));
}
export const useRecipes = () => useList("recipes", allRecipes);
export async function saveRecipe(r: Omit<SavedRecipe, "createdAt" | "updatedAt"> & { createdAt?: number }): Promise<SavedRecipe> {
  const now = Date.now();
  const row: SavedRecipe = { ...r, recipe: normalizeRecipe(r.recipe), createdAt: r.createdAt ?? now, updatedAt: now };
  await set(row.id, row, recipes);
  bump("recipes");
  return row;
}
export async function deleteRecipe(id: string) {
  await del(id, recipes);
  bump("recipes");
}

/* ---------- storage ---------- */

export interface StorageInfo {
  usage: number | null;
  quota: number | null;
  persisted: boolean | null;
}
export async function storageInfo(): Promise<StorageInfo> {
  const s = typeof navigator !== "undefined" ? navigator.storage : undefined;
  let usage: number | null = null, quota: number | null = null, persisted: boolean | null = null;
  try {
    const e = await s?.estimate?.();
    usage = e?.usage ?? null;
    quota = e?.quota ?? null;
  } catch {
    /* not available */
  }
  try {
    persisted = (await s?.persisted?.()) ?? null;
  } catch {
    persisted = null;
  }
  return { usage, quota, persisted };
}
/** Ask the browser not to clear this site's data under storage pressure. */
export async function requestPersist(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
/** Over 80 % of the space the browser allows. */
export const nearlyFull = (s: StorageInfo) => !!(s.usage && s.quota && s.usage / s.quota > 0.8);

export function useStorage() {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const refresh = useCallback(() => {
    storageInfo().then(setInfo);
  }, []);
  useEffect(() => {
    refresh();
    for (const k of Object.keys(listeners) as Kind[]) listeners[k].add(refresh);
    return () => {
      for (const k of Object.keys(listeners) as Kind[]) listeners[k].delete(refresh);
    };
  }, [refresh]);
  return [info, refresh] as const;
}

/* ---------- backup ---------- */

export const BACKUP_FORMAT = "rawdaddy-library";

/**
 * The whole library as a .zip: library.json (projects with their edits, presets, recipes, LUTs)
 * and, with `withPhotos`, every original photo under photos/.
 */
export async function backupLibrary(withPhotos: boolean): Promise<Blob> {
  const [ps, pr, rc, lu] = await Promise.all([allProjects(), allPresets(), allRecipes(), allLuts()]);
  const files: { filename: string; data: Uint8Array }[] = [];
  const json = { format: BACKUP_FORMAT, v: 1, exportedAt: Date.now(), withPhotos, projects: ps, presets: pr, recipes: rc, luts: lu };
  files.push({ filename: "library.json", data: strToU8(JSON.stringify(json)) });
  if (withPhotos) {
    for (const p of ps) {
      const b = await getPhoto(p.id);
      if (b) files.push({ filename: `photos/${p.id}`, data: new Uint8Array(await b.arrayBuffer()) });
    }
  }
  return zipFiles(files, 0);
}

export interface RestoreResult {
  projects: number;
  presets: number;
  recipes: number;
  luts: number;
  /** projects whose photo wasn't in the backup */
  missingPhotos: number;
}

/** Merge a backup (.zip from backupLibrary, or the older .json of LUTs). Existing items are kept. */
export async function restoreLibrary(file: File): Promise<RestoreResult> {
  const out: RestoreResult = { projects: 0, presets: 0, recipes: 0, luts: 0, missingPhotos: 0 };
  const buf = new Uint8Array(await file.arrayBuffer());
  let json: Record<string, unknown>;
  let photoFiles: Record<string, Uint8Array> = {};
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const z = unzipSync(buf);
    if (!z["library.json"]) throw new Error("That file isn't a RAWDaddy backup.");
    json = JSON.parse(strFromU8(z["library.json"]));
    photoFiles = z;
  } else {
    json = JSON.parse(new TextDecoder().decode(buf));
  }
  if (json.app === "rawdaddy" && Array.isArray(json.luts)) json = { format: BACKUP_FORMAT, luts: json.luts };
  if (json.format !== BACKUP_FORMAT) throw new Error("That file isn't a RAWDaddy backup.");

  const haveP = new Set(await keys(projects));
  for (const p of (json.projects as Project[]) ?? []) {
    if (!p?.id || haveP.has(p.id)) continue;
    const photo = photoFiles[`photos/${p.id}`];
    if (!photo && !(await getPhoto(p.id))) {
      out.missingPhotos++;
      continue;
    }
    if (photo) await set(p.id, new Blob([photo as BlobPart], { type: p.fileType || "image/jpeg" }), photos);
    await set(p.id, { ...p, edit: migrate(p.edit), history: (p.history ?? []).map(migrate) }, projects);
    out.projects++;
  }
  const haveS = new Set(await keys(presets));
  for (const p of (json.presets as SavedPreset[]) ?? []) {
    if (!p?.id || haveS.has(p.id)) continue;
    await set(p.id, { ...p, values: normalizePartial(p.values) }, presets);
    out.presets++;
  }
  const haveR = new Set(await keys(recipes));
  for (const r of (json.recipes as SavedRecipe[]) ?? []) {
    if (!r?.id || haveR.has(r.id)) continue;
    await set(r.id, { ...r, recipe: normalizeRecipe(r.recipe) }, recipes);
    out.recipes++;
  }
  const haveL = new Set((await allLuts()).map((l) => l.id));
  for (const l of (json.luts as SavedLut[]) ?? []) {
    if (typeof l?.id !== "string" || typeof l.cube !== "string" || haveL.has(l.id)) continue;
    await saveLut(l);
    out.luts++;
  }
  (["projects", "presets", "recipes"] as Kind[]).forEach(bump);
  return out;
}

/** Remove everything in the library (LUTs are cleared separately in Settings). */
export async function clearLibrary() {
  await Promise.all([clear(projects), clear(photos), clear(presets), clear(recipes)]);
  (["projects", "presets", "recipes"] as Kind[]).forEach(bump);
}
