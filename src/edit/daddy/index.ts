/**
 * Daddy Recipes: RAWDaddy's own film looks. Each film has versions (Warm, Cool, Night tungsten…,
 * or push and pull for pushed films) and each version exposure steps, from − − − to ++++: the "+"
 * steps lift the shadows for darker photos, the "−" steps deepen them for brighter ones.
 *
 * The data (recipes.json, not in the public source) loads on first use, as its own file,
 * and stays available offline like the rest of the app.
 */
import { neutral, type EditParams } from "../model";

export type DaddyKind = "remington" | "negative" | "slide" | "bw" | "instant" | "pushed" | "xp";
export const KIND_ORDER: DaddyKind[] = ["remington", "negative", "slide", "bw", "instant", "pushed", "xp"];
export const STEPS = ["---", "--", "-", "0", "+", "++", "+++", "++++"] as const;
export type Step = (typeof STEPS)[number];

export interface DaddyStep {
  step: Step;
  /** how much the step brightens a mid grey compared with the version's middle step, in stops */
  ev: number;
  /** the settings, as differences from the film's standard look (null: not set) */
  d: Record<string, unknown>;
}
export interface DaddyLook {
  name: string;
  steps: DaddyStep[];
}
export interface DaddyFilm {
  id: string;
  name: string;
  kind: DaddyKind;
  base: Record<string, unknown>;
  looks: DaddyLook[];
}

let loading: Promise<DaddyFilm[]> | null = null;
// recipes.json is © RemingtonX16 and kept out of the public source: without it, the list is empty
// (the build swaps in recipes.sample.json, see vite.config.ts; tests and scripts fall back here).
export const loadDaddy = (): Promise<DaddyFilm[]> =>
  // @ts-ignore -- recipes.json is absent from the public source; the build and the catch below cover that
  (loading ??= import("./recipes.json")
    .catch(() => import("./recipes.sample.json"))
    .then((m) => (m.default as unknown as { films: DaddyFilm[] }).films));

/** The settings of one step. */
export function stepValues(f: DaddyFilm, look: DaddyLook, step: Step): Partial<EditParams> {
  const s = look.steps.find((x) => x.step === step) ?? look.steps[0];
  const v: Record<string, unknown> = { ...f.base, ...s.d };
  for (const k of Object.keys(v)) if (v[k] === null) delete v[k];
  return v as Partial<EditParams>;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9+−-]+/g, "-").replace(/^-|-$/g, "") || "standard";
export const lookId = (f: DaddyFilm, look: DaddyLook, step: Step) => `daddy:${f.id}:${slug(look.name)}:${step}`;
export function parseLookId(films: DaddyFilm[], id: string | undefined) {
  if (!id?.startsWith("daddy:")) return null;
  const [, fid, lk, step] = id.split(":");
  const film = films.find((f) => f.id === fid);
  const look = film?.looks.find((l) => slug(l.name) === lk);
  return film && look ? { film, look, step: step as Step } : null;
}
export const lookTitle = (f: DaddyFilm, look: DaddyLook, step: Step, standard: string) =>
  [f.name, look.name || (f.looks.length > 1 ? standard : ""), step === "0" ? "" : stepLabel(step)].filter(Boolean).join(" · ");

/** "--" → "− −" */
export const stepLabel = (s: Step) => (s === "0" ? "0" : s.split("").map((c) => (c === "-" ? "−" : "+")).join(" "));
export const stepIndex = (s: Step) => STEPS.indexOf(s) - 3;

/** How bright a photo is: the median brightness (0..1) of a small copy of it. */
export function medianBrightness(canvas: HTMLCanvasElement | OffscreenCanvas): number {
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
  if (!ctx || !canvas.width || !canvas.height) return 0.45;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const hist = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < data.length; i += 8) {
    hist[Math.round(data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722)]++;
    n++;
  }
  let acc = 0;
  for (let v = 0; v < 256; v++) if ((acc += hist[v]) >= n / 2) return v / 255;
  return 0.45;
}

/**
 * The step that suits a photo of this brightness: dark photos get "+" steps (lifted shadows),
 * bright ones "−" steps; the nearest step the version has.
 */
export function autoStep(look: DaddyLook, median: number): Step {
  const want = median < 0.2 ? 2 : median < 0.32 ? 1 : median > 0.7 ? -2 : median > 0.58 ? -1 : 0;
  let best = look.steps[0].step, d = Infinity;
  for (const s of look.steps) {
    const i = stepIndex(s.step), dd = Math.abs(i - want) + (Math.abs(i) > Math.abs(want) ? 0.1 : 0);
    if (dd < d) {
      d = dd;
      best = s.step;
    }
  }
  return best;
}

/** The thumbnail settings of a film: its standard look's middle step. */
export function filmThumb(f: DaddyFilm): EditParams {
  const l = f.looks[0];
  return { ...neutral(), ...stepValues(f, l, l.steps.some((s) => s.step === "0") ? "0" : l.steps[0].step) };
}
