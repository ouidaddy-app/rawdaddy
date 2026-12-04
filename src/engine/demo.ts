import { LEVELS } from "./lut";

/** A made-up cross-processed film look (faded blacks, teal shadows, warm highlights), for the home page demo. */
export function demoFilmLut(n = LEVELS): Float32Array {
  const out = new Float32Array(n ** 3 * 3);
  for (let r = 0; r < n; r++)
    for (let g = 0; g < n; g++)
      for (let b = 0; b < n; b++) {
        const x = [r / (n - 1), g / (n - 1), b / (n - 1)];
        const lum = 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2];
        const o = ((r * n + g) * n + b) * 3;
        // soft S-curve with lifted blacks and rolled-off whites
        const tone = (v: number) => 0.11 + 0.8 * (v * v * (3 - 2 * v) * 0.65 + v * 0.35);
        const L = tone(lum);
        const split = [0.07 * L - 0.01, 0.025 * (1 - L), 0.09 * (1 - L) - 0.06 * L];
        for (let c = 0; c < 3; c++) {
          const sat = lum + (x[c] - lum) * 0.62; // pull saturation down
          const y = tone(sat) + split[c];
          out[o + c] = Math.min(1, Math.max(0, y));
        }
      }
  return out;
}

/** A hue × lightness test field, for previewing a LUT before the user picks a photo. */
export function testField(w: number, h: number): ImageData {
  const img = new ImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      // bottom 18%: neutral ramp, so tone and white balance shifts show
      if (t > 0.82) {
        const v = Math.round((x / (w - 1)) * 255);
        d[i] = d[i + 1] = d[i + 2] = v;
      } else {
        const hueDeg = (x / w) * 360;
        const l = 0.92 - (t / 0.82) * 0.84;
        const a = 0.85 * Math.min(l, 1 - l);
        // standard HSL -> RGB
        const f = (n: number) => {
          const k = (n + hueDeg / 30) % 12;
          return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        };
        const rgb = [f(0), f(8), f(4)];
        d[i] = Math.round(Math.min(1, Math.max(0, rgb[0])) * 255);
        d[i + 1] = Math.round(Math.min(1, Math.max(0, rgb[1])) * 255);
        d[i + 2] = Math.round(Math.min(1, Math.max(0, rgb[2])) * 255);
      }
      d[i + 3] = 255;
    }
  }
  return img;
}
