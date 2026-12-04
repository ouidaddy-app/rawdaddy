// Lists every English string passed to t(), tn() or k() in src/, one per line (JSON strings).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const files = [];
const walk = (d) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.tsx?$/.test(f) && files.push(join(d, f))));
walk(new URL("../src", import.meta.url).pathname);
const keys = new Set();
const rx = /\b(?:t|tn|k)\(\s*"((?:[^"\\]|\\.)*)"/g;
for (const f of files) {
  if (/i18n\/(fr|zh|index)(-[a-z]+)?\.tsx?$/.test(f)) continue;
  const s = readFileSync(f, "utf8");
  for (const m of s.matchAll(rx)) keys.add(JSON.parse(`"${m[1]}"`));
}
export default keys;
if (process.argv[1] === new URL(import.meta.url).pathname) for (const k of keys) console.log(JSON.stringify(k));
