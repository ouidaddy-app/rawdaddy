import { createStore, del, entries, get, set, clear } from "idb-keyval";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

/* ---------- settings (small, per device) ---------- */

export interface Settings {
  cubeSize: 17 | 33 | 65;
  autoSave: boolean;
  theme: "system" | "dark" | "light";
}
const DEFAULTS: Settings = { cubeSize: 33, autoSave: true, theme: "system" };
const KEY = "rd.settings";
const listeners = new Set<() => void>();

function readSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}
let current = readSettings();

export function setSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* private mode: keep in memory */
  }
  listeners.forEach((l) => l());
}

export function useSettings(): [Settings, (p: Partial<Settings>) => void] {
  const s = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => current,
    () => DEFAULTS, // pre-rendered pages show the defaults; the browser's own settings apply on load
  );
  return [s, setSettings];
}

/* ---------- saved LUTs (IndexedDB, on this device only) ---------- */

export interface SavedLut {
  id: string;
  name: string;
  createdAt: number;
  size: number;
  cube: string;
  thumb: string;
  warnings: string[];
  notes: string[];
  source: string;
}

const db = createStore("rawdaddy", "luts");
const projListeners = new Set<() => void>();
const bump = () => projListeners.forEach((l) => l());

export async function saveLut(l: SavedLut) {
  await set(l.id, l, db);
  bump();
}
export async function deleteLut(id: string) {
  await del(id, db);
  bump();
}
export async function renameLut(id: string, name: string) {
  const l = await get<SavedLut>(id, db);
  if (l) await saveLut({ ...l, name });
}
export async function clearLuts() {
  await clear(db);
  bump();
}
export async function allLuts(): Promise<SavedLut[]> {
  const rows = await entries<string, SavedLut>(db);
  return rows.map(([, v]) => v).sort((a, b) => b.createdAt - a.createdAt);
}

export function useLuts() {
  const [luts, setLuts] = useState<SavedLut[] | null>(null);
  const refresh = useCallback(() => {
    allLuts().then(setLuts).catch(() => setLuts([]));
  }, []);
  useEffect(() => {
    refresh();
    projListeners.add(refresh);
    return () => void projListeners.delete(refresh);
  }, [refresh]);
  return luts;
}

/* ---------- backup ---------- */

export async function exportBackup(): Promise<Blob> {
  const luts = await allLuts();
  return new Blob([JSON.stringify({ app: "rawdaddy", version: 1, exportedAt: Date.now(), luts })], {
    type: "application/json",
  });
}

/** Merge a backup in. Existing LUTs with the same id are kept as they are. Returns how many were added. */
export async function importBackup(file: File): Promise<number> {
  const data = JSON.parse(await file.text());
  if (data?.app !== "rawdaddy" || !Array.isArray(data.luts)) throw new Error("That file isn't a RAWDaddy backup.");
  const have = new Set((await allLuts()).map((l) => l.id));
  let added = 0;
  for (const l of data.luts as SavedLut[]) {
    if (typeof l?.id !== "string" || typeof l.cube !== "string" || have.has(l.id)) continue;
    await set(l.id, l, db);
    added++;
  }
  bump();
  return added;
}

/* ---------- downloads ---------- */

export function download(data: Blob | string, filename: string, type = "text/plain") {
  const blob = typeof data === "string" ? new Blob([data], { type }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function safeFilename(s: string) {
  return s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim() || "lut";
}
