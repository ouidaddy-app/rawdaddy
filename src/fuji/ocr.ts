/**
 * Read a recipe screenshot on this device with Tesseract.js (Apache-2.0), served from /ocr/ with
 * the app: no CDN, no upload. The first read downloads about 11 MB once; after that it works offline.
 */
import { parseText, type Found } from "./parse";

export async function readScreenshot(file: Blob, onProgress?: (p: number) => void): Promise<{ found: Found | null; text: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // small interface screenshots read far better enlarged, on white
    const scale = Math.min(3, Math.max(1, 1800 / img.naturalWidth));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const { createWorker } = await import("tesseract.js");
    const base = new URL("/ocr/", location.href).href;
    const worker = await createWorker("eng", 1, {
      workerPath: base + "worker.min.js",
      corePath: base,
      langPath: base + "lang",
      workerBlobURL: false,
      logger: (m: { status: string; progress: number }) => m.status === "recognizing text" && onProgress?.(m.progress),
    });
    try {
      const out = await worker.recognize(c);
      return { found: parseText(out.data.text, { ocr: true }), text: out.data.text };
    } finally {
      await worker.terminate();
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
