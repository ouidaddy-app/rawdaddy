/**
 * Handing finished photos to StripDaddy (strip.ouidaddy.app) without uploading them.
 *
 * Both apps run in this browser on the same site (ouidaddy.app) but on different origins, so they
 * can't read each other's storage directly. RAWDaddy keeps the photos in its own IndexedDB for a
 * short while; StripDaddy opens /handoff from this origin (as a hidden frame where the browser lets
 * it share storage, or in a small window that closes itself — Safari), and that page passes the
 * photos over with postMessage, only to StripDaddy's origin, then deletes them here.
 * public/handoff.js reads the same database, store and key.
 */
import { createStore, del, set } from "idb-keyval";
import { STRIP_URL } from "../config";
import type { Locale } from "../i18n";

/** The StripDaddy tools that make sense for a finished photo. (Its Watermark tool is for ID copies — "For … only" — so it isn't offered.) */
export type StripTool = "redact" | "resize" | "compress";
export const STRIP_TOOLS: StripTool[] = ["redact", "resize", "compress"];

/** StripDaddy's address (a local one can be swapped in for testing at build time). */
export const STRIP_ORIGIN = ((import.meta.env.VITE_STRIP_URL as string | undefined) || STRIP_URL).replace(/\/$/, "");

const store = () => createStore("rawdaddy-handoff", "files");

/** StripDaddy's own address for each tool, per language (its src/routes.ts). */
const STRIP_PATH: Record<StripTool, Record<Locale, string>> = {
  redact: { en: "/blur-redact", fr: "/fr/flouter-masquer", zh: "/zh/blur-redact" },
  resize: { en: "/resize-crop", fr: "/fr/redimensionner-recadrer", zh: "/zh/resize-crop" },
  compress: { en: "/compress", fr: "/fr/compresser", zh: "/zh/compress" },
};

/** The StripDaddy tool, in this language, told to collect the photos from RAWDaddy. */
export function stripLink(tool: StripTool, locale: Locale): string {
  return `${STRIP_ORIGIN}${STRIP_PATH[tool][locale]}?from=rawdaddy`;
}

/** Keep these photos for StripDaddy to collect (replacing any earlier batch it didn't collect). */
export async function handOff(files: File[]): Promise<void> {
  await set("batch", { at: Date.now(), files: files.map((f) => ({ name: f.name, type: f.type, blob: f })) }, store());
}

export async function dropHandOff(): Promise<void> {
  await del("batch", store()).catch(() => {});
}
