/** Other LUT formats, for apps that don't read .cube. Input LUTs are n^3, laid out [r][g][b][c]. */

/**
 * Autodesk / Lustre .3dl: a line of input steps (10-bit), then one line per point with 12-bit
 * integer output, blue changing fastest. Read by Resolve, Nuke, Flame, many cameras and monitors.
 */
export function write3dl(lut: ArrayLike<number>, n: number): string {
  const steps = Array.from({ length: n }, (_, i) => Math.round((i * 1023) / (n - 1)));
  const lines = [steps.join(" ")];
  const q = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 4095);
  for (let r = 0; r < n; r++)
    for (let g = 0; g < n; g++)
      for (let b = 0; b < n; b++) {
        const o = ((r * n + g) * n + b) * 3;
        lines.push(`${q(lut[o])} ${q(lut[o + 1])} ${q(lut[o + 2])}`);
      }
  return lines.join("\n") + "\n";
}

/**
 * A HALD CLUT image (level L: an L^2 cube in an L^3 x L^3 square, red fastest), for apps that take
 * a LUT as a picture: Affinity Photo, GIMP/G'MIC, darktable, ImageMagick, RawTherapee.
 * Returns RGBA pixels; the page turns them into a PNG.
 */
export function haldPixels(lut: ArrayLike<number>, n: number, level = 8): { rgba: Uint8ClampedArray; size: number } {
  const cube = level * level;
  const size = level * level * level;
  const rgba = new Uint8ClampedArray(size * size * 4);
  const m = n - 1;
  const sample = (r: number, g: number, b: number, c: number) => {
    // trilinear lookup at grid coordinates in 0..1
    const pr = r * m, pg = g * m, pb = b * m;
    const r0 = Math.min(Math.floor(pr), m - 1), g0 = Math.min(Math.floor(pg), m - 1), b0 = Math.min(Math.floor(pb), m - 1);
    const fr = pr - r0, fg = pg - g0, fb = pb - b0;
    const at = (ri: number, gi: number, bi: number) => lut[((ri * n + gi) * n + bi) * 3 + c];
    const c00 = at(r0, g0, b0) * (1 - fr) + at(r0 + 1, g0, b0) * fr;
    const c10 = at(r0, g0 + 1, b0) * (1 - fr) + at(r0 + 1, g0 + 1, b0) * fr;
    const c01 = at(r0, g0, b0 + 1) * (1 - fr) + at(r0 + 1, g0, b0 + 1) * fr;
    const c11 = at(r0, g0 + 1, b0 + 1) * (1 - fr) + at(r0 + 1, g0 + 1, b0 + 1) * fr;
    return (c00 * (1 - fg) + c10 * fg) * (1 - fb) + (c01 * (1 - fg) + c11 * fg) * fb;
  };
  let i = 0;
  for (let b = 0; b < cube; b++)
    for (let g = 0; g < cube; g++)
      for (let r = 0; r < cube; r++, i++) {
        const x = [r / (cube - 1), g / (cube - 1), b / (cube - 1)];
        for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.round(Math.min(1, Math.max(0, sample(x[0], x[1], x[2], c))) * 255);
        rgba[i * 4 + 3] = 255;
      }
  return { rgba, size };
}
