// Copies Tesseract.js (Apache-2.0) into public/ocr so screenshot reading works offline and nothing
// is fetched from a CDN. Loaded only when someone reads a screenshot in Fuji Studio.
import { copyFile, mkdir, stat } from "node:fs/promises";
const root = new URL("..", import.meta.url).pathname;
const out = root + "public/ocr/";
const files = [
  ["node_modules/tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "lang/eng.traineddata.gz"],
];
await mkdir(out + "lang", { recursive: true });
for (const [from, to] of files) {
  try {
    const a = await stat(root + from), b = await stat(out + to).catch(() => null);
    if (!b || b.size !== a.size) await copyFile(root + from, out + to);
  } catch (e) {
    console.warn("OCR file missing:", from, e.message);
  }
}
console.log("OCR files ready in public/ocr");
