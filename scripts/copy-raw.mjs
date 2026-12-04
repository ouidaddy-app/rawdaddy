// Copies the LibRaw WebAssembly build (libraw-wasm 1.6.0: LibRaw 0.22.1 + Little CMS 2.19.1) into public/raw,
// so RAW files are developed on the device and nothing is fetched from a CDN. Cached for offline use.
import { copyFile, mkdir, stat } from "node:fs/promises";
const root = new URL("..", import.meta.url).pathname;
const out = root + "public/raw/";
const files = [
  ["node_modules/libraw-wasm/dist/worker.js", "worker.js"],
  ["node_modules/libraw-wasm/dist/libraw.wasm", "libraw.wasm"],
];
await mkdir(out, { recursive: true });
for (const [from, to] of files) {
  const a = await stat(root + from), b = await stat(out + to).catch(() => null);
  if (!b || b.size !== a.size || b.mtimeMs < a.mtimeMs) await copyFile(root + from, out + to);
}
console.log("RAW engine ready in public/raw");
