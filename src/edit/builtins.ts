/**
 * RAWDaddy's own looks, written for this app (no third-party presets are bundled).
 * Names and moods are English dictionary keys; the pages translate them.
 */
import { k } from "../i18n";
import { neutral, type EditParams, type Point } from "./model";

export interface BuiltinPreset {
  id: string;
  name: string;
  mood: string;
  blurb: string;
  values: Partial<EditParams>;
}

export const MOODS = [k("Clean"), k("Film"), k("Moody"), k("Black & white")] as const;

const g = neutral().grade;
const grade = (o: Partial<EditParams["grade"]>): EditParams["grade"] => ({ ...g, ...o });
const curve = (...pts: Point[]): Point[] => pts;
const band = (o: Partial<Record<0 | 1 | 2 | 3 | 4 | 5 | 6 | 7, number>>) => Array.from({ length: 8 }, (_, i) => o[i as 0] ?? 0);

export const BUILTINS: BuiltinPreset[] = [
  {
    id: "b:daylight",
    name: k("Daylight Clean"),
    mood: "Clean",
    blurb: k("A little more contrast and colour, nothing else."),
    values: { contrast: 12, highlights: -15, shadows: 12, vibrance: 14, clarity: 6 },
  },
  {
    id: "b:soft-matte",
    name: k("Soft Matte"),
    mood: "Clean",
    blurb: k("Lifted blacks, gentle contrast, calm colour."),
    values: { contrast: -10, saturation: -8, curve: curve([0, 22], [64, 70], [192, 190], [255, 245]) },
  },
  {
    id: "b:crisp",
    name: k("Crisp Pop"),
    mood: "Clean",
    blurb: k("Punchy and clear, for bright days."),
    values: { contrast: 22, whites: 10, blacks: -10, clarity: 18, vibrance: 22, sharpness: 30 },
  },
  {
    id: "b:faded-print",
    name: k("Faded Print"),
    mood: "Film",
    blurb: k("A warm, washed-out print with soft grain."),
    values: {
      temp: 8, saturation: -14, curve: curve([0, 28], [70, 78], [180, 182], [255, 238]),
      grade: grade({ shadows: { h: 200, s: 10, l: 0 }, highlights: { h: 45, s: 14, l: 0 } }),
      grain: { amount: 22, size: 30, roughness: 55 },
    },
  },
  {
    id: "b:summer-neg",
    name: k("Summer Negative"),
    mood: "Film",
    blurb: k("Warm skin, teal shadows, a negative-film curve."),
    values: {
      temp: 10, contrast: 8, curve: curve([0, 12], [64, 58], [128, 132], [192, 200], [255, 248]),
      hue: band({ 1: -4, 3: 18, 4: -8 }), sat: band({ 1: 8, 2: -10, 3: -25, 5: -12 }),
      grade: grade({ shadows: { h: 190, s: 16, l: 0 }, highlights: { h: 38, s: 12, l: 0 } }),
      grain: { amount: 15, size: 25, roughness: 50 },
    },
  },
  {
    id: "b:expired",
    name: k("Expired 400"),
    mood: "Film",
    blurb: k("A magenta cast, faded blacks and heavy grain."),
    values: {
      tint: 14, temp: 4, saturation: -10, contrast: -6, curve: curve([0, 34], [64, 76], [192, 188], [255, 232]),
      curveB: curve([0, 18], [255, 238]),
      grain: { amount: 38, size: 40, roughness: 65 }, vignette: { amount: -14, midpoint: 45, feather: 70 },
    },
  },
  {
    id: "b:street-chrome",
    name: k("Street Chrome"),
    mood: "Film",
    blurb: k("Muted colour, deep blues, firm contrast."),
    values: {
      contrast: 16, saturation: -18, shadows: -8, hue: band({ 0: 6, 3: 8, 5: -10 }),
      sat: band({ 3: -20, 4: -15, 5: -10 }), lum: band({ 5: -14, 4: -8 }), grain: { amount: 12, size: 20, roughness: 50 },
    },
  },
  {
    id: "b:teal-dusk",
    name: k("Teal Dusk"),
    mood: "Moody",
    blurb: k("Cool shadows, amber highlights, cinema contrast."),
    values: {
      contrast: 14, highlights: -20, saturation: -6,
      grade: grade({ shadows: { h: 192, s: 28, l: -4 }, highlights: { h: 36, s: 22, l: 0 }, balance: -10 }),
      vignette: { amount: -18, midpoint: 40, feather: 60 },
    },
  },
  {
    id: "b:low-light",
    name: k("Low Light"),
    mood: "Moody",
    blurb: k("Darker, quieter, with weight in the shadows."),
    values: { exposure: -0.3, contrast: 10, blacks: -18, shadows: -10, vibrance: -10, vignette: { amount: -26, midpoint: 35, feather: 55 } },
  },
  {
    id: "b:forest",
    name: k("Forest Floor"),
    mood: "Moody",
    blurb: k("Olive greens and earthy, soft colour."),
    values: { temp: 6, saturation: -10, hue: band({ 2: -10, 3: -22, 4: -10 }), sat: band({ 3: -24, 4: -18 }), lum: band({ 3: -10 }), contrast: 6 },
  },
  {
    id: "b:silver",
    name: k("Silver"),
    mood: "Black & white",
    blurb: k("Clean black and white with bright skin."),
    values: { mono: true, contrast: 18, grayMix: band({ 0: 12, 1: 16, 5: -12 }), clarity: 10 },
  },
  {
    id: "b:ink",
    name: k("Ink"),
    mood: "Black & white",
    blurb: k("Hard contrast, dark skies, coarse grain."),
    values: {
      mono: true, contrast: 34, blacks: -14, grayMix: band({ 0: 25, 1: 18, 4: -30, 5: -40 }),
      grain: { amount: 32, size: 35, roughness: 60 },
    },
  },
  {
    id: "b:warm-mono",
    name: k("Warm Mono"),
    mood: "Black & white",
    blurb: k("Soft, warm-toned black and white."),
    values: {
      mono: true, contrast: -6, curve: curve([0, 16], [128, 132], [255, 246]),
      grade: grade({ global: { h: 38, s: 18, l: 0 } }), grain: { amount: 14, size: 25, roughness: 50 },
    },
  },
];
