import type { ApplyRequest, ApplyResponse } from "../engine/apply.worker";
import { isIOS } from "./exportLut";

let worker: Worker | null = null;
const pending = new Map<string, { resolve: (b: Blob) => void; reject: (e: Error) => void }>();

/** Safari on iPhone and iPad won't make a canvas over about 16.7 million pixels. */
export const maxSide = (): number => (isIOS() ? 4096 : Infinity);

function encode(rgba: Uint8ClampedArray, width: number, height: number, quality: number): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  c.getContext("2d")!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error("JPEG encoding failed."))), "image/jpeg", quality));
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("../engine/apply.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = async (e: MessageEvent<ApplyResponse>) => {
      const d = e.data;
      const p = pending.get(d.id);
      if (!p) return;
      pending.delete(d.id);
      if (!d.ok) p.reject(new Error(d.error));
      else if ("jpeg" in d) p.resolve(d.jpeg);
      else encode(d.rgba, d.width, d.height, 0.92).then(p.resolve, p.reject);
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message || "The processing worker crashed."));
      pending.clear();
      worker = null;
    };
  }
  return worker;
}

/** A photo with the LUT applied, as a JPEG. The pixel buffer is handed to the worker, not copied. */
export function applyToPhoto(req: Omit<ApplyRequest, "id" | "quality">, quality = 0.92): Promise<Blob> {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ ...req, quality, id }, [req.rgba.buffer]);
  });
}
