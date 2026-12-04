import { embeddedProfileName, isSrgbName } from "./icc";
import { healCanvas, type Spot } from "../edit/spots";
import type { Detail, RawDev } from "../raw/raw";
import { rawBase, shrinkLinear, type RawTone } from "../raw/tone";
import { neutral } from "../edit/model";
import { isIOS } from "./exportLut";

export interface Decoded {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** Name of a non-sRGB profile the browser converted from, if any. */
  convertedFrom: string | null;
  /** Small JPEG data URL for lists. */
  thumb: string;
}

export class DecodeError extends Error {}

type Source = { img: CanvasImageSource; width: number; height: number; done: () => void };

function isTiff(b: Uint8Array) {
  return (b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42);
}
function isHeic(name: string, type: string) {
  return /\.(heic|heif)$/i.test(name) || /heic|heif/i.test(type);
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
  if (!ctx) throw new DecodeError("This browser can't give us a canvas to read the image.");
  return { c, ctx };
}

function readPixels(ctx: CanvasRenderingContext2D, w: number, h: number): ImageData {
  try {
    return ctx.getImageData(0, 0, w, h, { colorSpace: "srgb" });
  } catch {
    return ctx.getImageData(0, 0, w, h);
  }
}

/**
 * Colour-managed decode, newest API first. Older Safari rejects some createImageBitmap options,
 * and a plain <img> is the most widely colour-managed path of all, so fall back step by step.
 */
async function load(file: Blob): Promise<Source> {
  const attempts: (() => Promise<ImageBitmap>)[] = [
    () => createImageBitmap(file, { colorSpaceConversion: "default", imageOrientation: "from-image" }),
    () => createImageBitmap(file),
  ];
  if (typeof createImageBitmap === "function") {
    for (const attempt of attempts) {
      try {
        const bmp = await attempt();
        return { img: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close() };
      } catch {
        /* next */
      }
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new DecodeError("decode failed");
  }
}

function thumbOf(source: CanvasImageSource, w: number, h: number): string {
  const s = 160;
  const scale = s / Math.max(w, h);
  const { c, ctx } = makeCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8);
}

async function decodeTiff(buf: ArrayBuffer): Promise<Decoded> {
  const UTIF = (await import("utif2")).default;
  const ifds = UTIF.decode(buf);
  if (!ifds.length) throw new DecodeError("That TIFF has no image inside.");
  const page = ifds[0];
  UTIF.decodeImage(buf, page);
  const width = page.width as number;
  const height = page.height as number;
  const rgba = new Uint8ClampedArray(UTIF.toRGBA8(page));
  const { c, ctx } = makeCanvas(width, height);
  ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
  return { rgba, width, height, convertedFrom: null, thumb: thumbOf(c, width, height) };
}

async function decodeWithBrowser(file: File, buf: ArrayBuffer): Promise<Decoded> {
  const src = await load(file);
  try {
    const { width, height } = src;
    const { ctx } = makeCanvas(width, height);
    ctx.drawImage(src.img, 0, 0);
    const data = readPixels(ctx, width, height).data;
    const thumb = thumbOf(src.img, width, height);
    const name = await embeddedProfileName(buf);
    return { rgba: data, width, height, convertedFrom: name && !isSrgbName(name) ? name : null, thumb };
  } finally {
    src.done();
  }
}

/** Decode any image the browser can open into sRGB RGBA pixels. */
export async function decodeImage(file: File): Promise<Decoded> {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf, 0, Math.min(16, buf.byteLength));

  if (isTiff(head)) {
    // Safari opens TIFF natively (with colour management); elsewhere use a JS decoder
    try {
      return await decodeWithBrowser(file, buf);
    } catch {
      return decodeTiff(buf);
    }
  }
  try {
    return await decodeWithBrowser(file, buf);
  } catch (e) {
    if (e instanceof DecodeError && e.message !== "decode failed") throw e;
    if (isHeic(file.name, file.type)) {
      throw new DecodeError("This browser can't open HEIC files. Export the chart from the app as JPEG or PNG instead.");
    }
    throw new DecodeError("Couldn't open this file as an image. Use a JPEG, PNG, WebP or TIFF export.");
  }
}

/** Downscaled pixels of a photo, for previews. */
export async function decodePreview(file: File, maxSide = 1200): Promise<ImageData> {
  const src = await load(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    const { ctx } = makeCanvas(w, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src.img, 0, 0, w, h);
    return readPixels(ctx, w, h);
  } finally {
    src.done();
  }
}

/** How to develop a RAW file, when the photo is one. */
export interface RawOptions {
  dev: RawDev;
  /** Full-size detail for exports ("best" is slower); previews always develop at half size. */
  detail?: Exclude<Detail, "preview">;
  /** The developed photo's long side, when known, to decide whether half size is enough. */
  long?: number;
  /** RAW tone (white balance, exposure, highlights, shadows, whites, blacks) applied from the
   * 16-bit data; the caller then renders with lutParamsForRaw(). Omitted: the default development. */
  tone?: RawTone;
}

/**
 * A photo drawn into a canvas (colour-managed to sRGB), at most maxSide pixels on its long side,
 * with its full size. The editor keeps this as its source; export calls it again without a limit.
 * RAW files are developed on the device first (see src/raw).
 */
export async function photoCanvas(
  file: Blob,
  maxSide = Infinity,
  raw?: RawOptions,
  /** spot removal, applied to the picture at the size made */
  spots?: Spot[],
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number; fullWidth: number; fullHeight: number; raw?: boolean }> {
  const f = file instanceof File ? file : new File([file], "photo", { type: file.type });
  let source: CanvasImageSource, fw: number, fh: number, done = () => {};
  const { isRawFile, developCached, DEFAULT_RAW } = await import("../raw/raw");
  if (await isRawFile(file)) {
    const dev = raw?.dev ?? DEFAULT_RAW;
    // half size is plenty unless the caller needs more pixels than it has
    const half = (raw?.long ?? 8000) / 2;
    const detail: Detail = maxSide <= half * 1.02 || isIOS() ? "preview" : (raw?.detail ?? "standard");
    const d = await developCached(file, dev, detail);
    const full = detail === "preview" && d.info.width ? [d.info.width, d.info.height] : [d.width, d.height];
    // shrink the linear data (better than shrinking the 8-bit picture), then apply the tone
    const s = shrinkLinear(d.lin, d.width, d.height, maxSide);
    const tone = raw?.tone ?? neutral();
    // noise reduction in the worker, at the size being made (the cached development stays as it is)
    const { denoiseLin } = await import("../edit/renderClient");
    const lin = await denoiseLin(s.lin, s.width, s.height, tone, d.scale, s.lin === d.lin);
    const { c, ctx } = makeCanvas(s.width, s.height);
    const img = ctx.createImageData(s.width, s.height);
    rawBase(lin, s.width, s.height, tone, d.scale, img.data);
    ctx.putImageData(img, 0, 0);
    healCanvas(ctx as CanvasRenderingContext2D, spots, s.width, s.height);
    return { canvas: c as HTMLCanvasElement, width: s.width, height: s.height, fullWidth: full[0], fullHeight: full[1], raw: true };
  }
  try {
    const src = await load(f);
    source = src.img;
    fw = src.width;
    fh = src.height;
    done = src.done;
  } catch {
    // TIFF outside Safari, or something only the JS decoder reads
    const d = await decodeImage(f);
    const { c, ctx } = makeCanvas(d.width, d.height);
    ctx.putImageData(new ImageData(d.rgba as Uint8ClampedArray<ArrayBuffer>, d.width, d.height), 0, 0);
    source = c;
    fw = d.width;
    fh = d.height;
  }
  try {
    const scale = Math.min(1, maxSide / Math.max(fw, fh));
    const w = Math.max(1, Math.round(fw * scale)), h = Math.max(1, Math.round(fh * scale));
    const { c, ctx } = makeCanvas(w, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, w, h);
    healCanvas(ctx as CanvasRenderingContext2D, spots, w, h);
    return { canvas: c as HTMLCanvasElement, width: w, height: h, fullWidth: fw, fullHeight: fh };
  } finally {
    done();
  }
}
