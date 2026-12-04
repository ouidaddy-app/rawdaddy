import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { existsSync } from "node:fs";

/**
 * Daddy Recipes data (src/edit/daddy/recipes.json) is © RemingtonX16 and not in the public source.
 * Without it the build uses an empty list (recipes.sample.json) and the Daddy tab says so.
 */
const RECIPES = existsSync(new URL("./src/edit/daddy/recipes.json", import.meta.url)) ? "./recipes.json" : "./recipes.sample.json";

export default defineConfig({
  resolve: { alias: [{ find: /^\.\/recipes\.json$/, replacement: RECIPES }] },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "favicon.png", "favicon-32.png", "apple-touch-icon.png", "chart/preset-chart.png", "chart/preset-chart.jpg"],
      manifest: {
        name: "RAWDaddy — photography workspace",
        short_name: "RAWDaddy",
        description: "Edit photos, use Lightroom presets and Fujifilm recipes, copy styles as LUTs. Runs on your device; files never leave it.",
        categories: ["photo", "graphics", "utilities"],
        theme_color: "#151719",
        background_color: "#151719",
        display: "standalone",
        start_url: "/",
        scope: "/",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      // the service worker is rebuilt by scripts/prerender.mjs once the pre-rendered pages exist
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,jpg,svg,woff2,txt}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  worker: { format: "es" },
  // production bundles: strip comments and drop console/debugger, so the shipped code carries no
  // notes or logging. (Minification can't protect client-side code from copying — it only removes
  // readable names and comments — and heavy obfuscation would fight the GPL licence and slow the app.)
  esbuild: { legalComments: "none", drop: ["debugger"], pure: ["console.log", "console.debug", "console.info"] },
  build: { sourcemap: false, cssMinify: true },
  // the RAW engine uses WebAssembly threads, which need a cross-origin isolated page (same headers as public/_headers)
  server: { headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } },
  preview: { headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" } },
});
