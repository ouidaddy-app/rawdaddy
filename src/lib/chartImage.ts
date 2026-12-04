import { applyLut, makeChart, SIZE } from "../engine/lut";

let cache: ImageData | null = null;

/** The blank chart at 1/3 size (4 px patches), nearest-neighbour so patches stay crisp. */
export function chartThumb(): ImageData {
  if (cache) return cache;
  const full = makeChart();
  const s = SIZE / 3;
  const img = new ImageData(s, s);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const src = ((y * 3 + 1) * SIZE + (x * 3 + 1)) * 4;
      const dst = (y * s + x) * 4;
      img.data[dst] = full[src];
      img.data[dst + 1] = full[src + 1];
      img.data[dst + 2] = full[src + 2];
      img.data[dst + 3] = 255;
    }
  cache = img;
  return img;
}

export function withLut(img: ImageData, lut: ArrayLike<number>, n: number, strength = 1): ImageData {
  const out = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
  applyLut(out.data, lut, n, strength);
  return out;
}
