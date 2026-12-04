/// <reference lib="webworker" />
/** Applies a LUT to a full-size photo and encodes it as JPEG, off the main thread. */
import { applyLut } from "./lut";

export type ApplyRequest = {
  id: string;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  lut: Float32Array;
  n: number;
  strength: number;
  quality: number;
};

export type ApplyResponse =
  | { id: string; ok: true; jpeg: Blob }
  /** this browser can't encode in a worker: the page encodes the pixels itself */
  | { id: string; ok: true; rgba: Uint8ClampedArray; width: number; height: number }
  | { id: string; ok: false; error: string };

self.onmessage = async (e: MessageEvent<ApplyRequest>) => {
  const { id, rgba, width, height, lut, n, strength, quality } = e.data;
  try {
    applyLut(rgba, lut, n, strength);
    if (typeof OffscreenCanvas === "function") {
      try {
        const c = new OffscreenCanvas(width, height);
        const ctx = c.getContext("2d");
        if (ctx) {
          ctx.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
          const jpeg = await c.convertToBlob({ type: "image/jpeg", quality });
          (self as unknown as Worker).postMessage({ id, ok: true, jpeg } satisfies ApplyResponse);
          return;
        }
      } catch {
        /* fall through to the page */
      }
    }
    (self as unknown as Worker).postMessage({ id, ok: true, rgba, width, height } satisfies ApplyResponse, [rgba.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies ApplyResponse);
  }
};
