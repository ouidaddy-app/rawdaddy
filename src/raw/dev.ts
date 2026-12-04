/** RAW development settings: pure data, safe in workers and tests. */

/** How a RAW file is developed before editing. */
export interface RawDev {
  wb: "camera" | "auto";
  highlights: "clip" | "recover";
}
export const DEFAULT_RAW: RawDev = { wb: "camera", highlights: "clip" };
export const rawKey = (d: RawDev) => `${d.wb}|${d.highlights}`;

export function normalizeRaw(v: unknown): RawDev {
  const o = (v ?? {}) as Partial<RawDev>;
  return { wb: o.wb === "auto" ? "auto" : "camera", highlights: o.highlights === "recover" ? "recover" : "clip" };
}
