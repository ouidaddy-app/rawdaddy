/**
 * Runs after `vite build` (see the build script in package.json):
 *  1. pre-renders every page in every language to real HTML (dist/index.html, dist/lut.html,
 *     dist/fr/lut.html, dist/zh/lut.html, … and a 404.html per language),
 *     with its own title, description, canonical link, social preview tags and structured data;
 *  2. writes sitemap.xml and robots.txt;
 *  3. rebuilds the offline cache (service worker) so it includes the pre-rendered pages.
 *
 * Cloudflare Pages serves /lut from lut.html, and 404.html (with a 404 status) for unknown paths.
 */
import { mkdir, readFile, writeFile, readdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { generateSW } from "workbox-build";

/**
 * A Content-Security-Policy for one finished page, delivered as a <meta> so each page can carry the
 * hashes of its own inline scripts (react-dom/static emits a small reveal runtime whose text differs
 * per page). It confines the page to this origin: scripts, styles, fonts, images, connections and
 * workers all from 'self' only (plus data:/blob: images and WebAssembly), nothing can be embedded or
 * sent elsewhere. A <meta> policy does not reach into Web Workers, so the RAW engine's worker — which
 * uses new Function via emscripten — keeps running. frame-ancestors (framing) is set as a real header
 * in public/_headers, since <meta> ignores it.
 */
function cspMeta(html) {
  const hashes = new Set();
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1];
    if (/\bsrc\s*=/i.test(attrs)) continue; // external scripts: covered by 'self'
    const type = (attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i)?.[1] ?? "").toLowerCase();
    if (type && !/^(module|text\/javascript|application\/javascript|text\/ecmascript)$/.test(type)) continue; // ld+json etc. are data, not script
    hashes.add(`'sha256-${createHash("sha256").update(m[2], "utf8").digest("base64")}'`);
  }
  const policy = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    `script-src 'self' 'wasm-unsafe-eval' ${[...hashes].join(" ")}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "form-action 'self'",
    "upgrade-insecure-requests",
  ].join("; ");
  // first thing in <head>, so it governs everything that follows
  return html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
}

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = root + "dist/";

// The pages draw the colour chart into an ImageData during render; Node has no such class.
globalThis.ImageData ??= class ImageData {
  constructor(a, b, c) {
    if (typeof a === "number") [this.width, this.height, this.data] = [a, b, new Uint8ClampedArray(a * b * 4)];
    else [this.data, this.width, this.height] = [a, b, c ?? a.length / 4 / b];
  }
};

const { render, ALL_PAGES, SITE_URL, isIndexed, metaFor, notFound, LANG, LOCALES, OG_LOCALE, pathFor } = await import(
  pathToFileURL(root + "dist-ssr/entry-server.js").href
);
const template = await readFile(dist + "index.html", "utf8");

const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const OG_ALT = {
  en: "RAWDaddy: phone presets to LUTs, film profiles for new cameras",
  fr: "RAWDaddy : préréglages mobiles en LUT, profils film pour nouveaux appareils",
  zh: "RAWDaddy：手機濾鏡預設轉 LUT，為新相機重建底片描述檔",
};

function page(html, { page: id, locale }, meta) {
  const url = SITE_URL + (id ? pathFor(id, locale) : "/");
  const alternates =
    id && meta.index
      ? [
          ...LOCALES.map((l) => `<link rel="alternate" hreflang="${LANG[l]}" href="${SITE_URL + pathFor(id, l)}" />`),
          `<link rel="alternate" hreflang="x-default" href="${SITE_URL + pathFor(id, "en")}" />`,
        ]
      : [];
  const tags = [
    `<meta name="robots" content="${meta.index ? "index, follow" : "noindex, follow"}" />`,
    meta.index ? `<link rel="canonical" href="${url}" />` : "",
    ...alternates,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="RAWDaddy" />`,
    `<meta property="og:locale" content="${OG_LOCALE[locale]}" />`,
    ...LOCALES.filter((l) => l !== locale).map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALE[l]}" />`),
    `<meta property="og:title" content="${esc(meta.title)}" />`,
    `<meta property="og:description" content="${esc(meta.description)}" />`,
    meta.index ? `<meta property="og:url" content="${url}" />` : "",
    `<meta property="og:image" content="${SITE_URL}/og.png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(OG_ALT[locale])}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    meta.jsonLd
      ? `<script type="application/ld+json">${JSON.stringify(meta.jsonLd).replace(/</g, "\\u003c")}</script>`
      : "",
  ].filter(Boolean);
  const out = template
    .replace(/<html lang="[^"]*">/, `<html lang="${LANG[locale]}">`)
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(meta.title)}</title>`)
    .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(meta.description)}" />`)
    .replace("</head>", `    ${tags.join("\n    ")}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root">${html}</div>`);
  // add the CSP last, so its hashes cover the inline scripts this page ended up with
  return cspMeta(out);
}

const written = [];
for (const p of ALL_PAGES) {
  // Cloudflare Pages serves /fr/lut from fr/lut.html and /fr/ from fr/index.html
  const file = p.path.endsWith("/") ? `${p.path.slice(1)}index.html` : `${p.path.slice(1)}.html`;
  await mkdir(dirname(dist + file), { recursive: true });
  await writeFile(dist + file, page(await render(p.path), p, metaFor(p.page, p.locale)));
  written.push(file);
}
// Cloudflare Pages uses the 404.html nearest the missing path, so each language gets its own
for (const l of LOCALES) {
  const prefix = l === "en" ? "" : `${l}/`;
  await writeFile(dist + prefix + "404.html", page(await render(`/${prefix}this-page-does-not-exist`), { page: null, locale: l }, notFound(l)));
  written.push(prefix + "404.html");
}

// sitemap (with each page's other languages) + robots
const today = new Date().toISOString().slice(0, 10);
const indexed = ALL_PAGES.filter((p) => isIndexed(p.page));
const alt = (id) =>
  LOCALES.map((l) => `    <xhtml:link rel="alternate" hreflang="${LANG[l]}" href="${SITE_URL + pathFor(id, l)}"/>`).join("\n") +
  `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE_URL + pathFor(id, "en")}"/>`;
await writeFile(
  dist + "sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n` +
    indexed.map((p) => `  <url>\n    <loc>${SITE_URL + p.path}</loc>\n    <lastmod>${today}</lastmod>\n${alt(p.page)}\n  </url>`).join("\n") +
    `\n</urlset>\n`,
);
await writeFile(dist + "robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);

// offline cache, rebuilt now that the pages exist
for (const f of await readdir(dist)) if (/^workbox-.*\.js$/.test(f) || f === "sw.js") await rm(dist + f);
const sw = await generateSW({
  globDirectory: dist,
  globPatterns: ["**/*.{js,css,html,png,jpg,svg,woff2,txt,webmanifest}", "raw/*.wasm"],
  // the screenshot reader (~11 MB) is cached the first time it's used, not on install
  globIgnores: ["sw.js", "workbox-*.js", "robots.txt", "ocr/**", "handoff.html", "handoff.js"], // the hand-off page keeps its own headers (public/_headers), so it always comes from the network
  runtimeCaching: [
    { urlPattern: /\/ocr\//, handler: "CacheFirst", options: { cacheName: "rawdaddy-ocr", expiration: { maxEntries: 8 } } },
  ],
  swDest: dist + "sw.js",
  sourcemap: false,
  maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
  dontCacheBustURLsMatching: /^assets\//,
  cleanupOutdatedCaches: true,
  clientsClaim: true,
  skipWaiting: true,
  // /lut is served from lut.html; Workbox maps clean URLs to their .html file by default
  directoryIndex: "index.html",
  mode: "production",
});

console.log(`Pre-rendered ${written.length} pages: ${written.join(", ")}`);
console.log(`Sitemap: ${indexed.length} URLs. Offline cache: ${sw.count} files, ${(sw.size / 1024).toFixed(0)} KB.`);
