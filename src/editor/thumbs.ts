/**
 * Small previews of looks (presets, recipes, LUTs) on a given photo or the sample scene.
 * Rendered one at a time in the background and remembered, so long lists stay smooth.
 */
import { useEffect, useState } from "react";
import { parseCube } from "../engine/lut";
import type { EditParams } from "../edit/model";
import type { ExtLut } from "../edit/render.worker";
import { makeCanvas, render } from "../edit/renderClient";
import { allLuts } from "../lib/store";

const cache = new Map<string, string>();
let chain: Promise<unknown> = Promise.resolve();

export interface ThumbSource {
  key: string;
  canvas: HTMLCanvasElement;
}

/** A source scaled down once, for thumbnails. */
export function thumbSource(key: string, src: HTMLCanvasElement, maxSide = 220): ThumbSource {
  const s = Math.min(1, maxSide / Math.max(src.width, src.height));
  const { c, ctx } = makeCanvas(Math.max(1, Math.round(src.width * s)), Math.max(1, Math.round(src.height * s)));
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return { key, canvas: c };
}

export function lookThumb(src: ThumbSource, key: string, params: EditParams, ext?: ExtLut | null): Promise<string> {
  const k = `${src.key}|${key}`;
  const hit = cache.get(k);
  if (hit) return Promise.resolve(hit);
  const job = chain.then(async () => {
    const again = cache.get(k);
    if (again) return again;
    const img = await render(src.canvas, src.canvas.width, src.canvas.height, params, Math.max(src.canvas.width, src.canvas.height), 17, ext);
    const { c, ctx } = makeCanvas(img.width, img.height);
    ctx.putImageData(img, 0, 0);
    const url = c.toDataURL("image/jpeg", 0.82);
    cache.set(k, url);
    return url;
  });
  chain = job.catch(() => {});
  return job;
}

export function useLookThumb(src: ThumbSource | null, key: string, params: EditParams | null, ext?: ExtLut | null): string | null {
  const [url, setUrl] = useState<string | null>(() => (src ? cache.get(`${src.key}|${key}`) ?? null : null));
  useEffect(() => {
    let live = true;
    if (!src || !params) return;
    lookThumb(src, key, params, ext).then((u) => live && setUrl(u), () => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src?.key, key]);
  return url;
}

/* ---------- saved LUTs as a layer ---------- */

const parsed = new Map<string, { lut: Float32Array; n: number }>();
/** A saved LUT, parsed, for laying over an edit. Null if it was deleted. */
export async function extLut(layer: { id: string; amount: number } | null): Promise<ExtLut | null> {
  if (!layer) return null;
  let p = parsed.get(layer.id);
  if (!p) {
    const l = (await allLuts()).find((x) => x.id === layer.id);
    if (!l) return null;
    p = parseCube(l.cube);
    parsed.set(layer.id, p);
  }
  return { key: layer.id, lut: p.lut, n: p.n, amount: layer.amount };
}
export function extFromCube(id: string, cube: string, amount = 1): ExtLut {
  let p = parsed.get(id);
  if (!p) {
    p = parseCube(cube);
    parsed.set(id, p);
  }
  return { key: id, lut: p.lut, n: p.n, amount };
}
