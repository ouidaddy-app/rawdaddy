/**
 * Build-time pre-rendering: turns each page into real HTML so search engines (and people on slow
 * connections) see the content before any JavaScript runs. Used only by scripts/prerender.mjs.
 */
import { StrictMode } from "react";
import { prerender } from "react-dom/static";
import { StaticRouter } from "react-router-dom";
import { AppRoutes } from "./App";

export { ALL_PAGES, SITE_URL, isIndexed, metaFor, notFound } from "./seo";
export { LANG, LOCALES, OG_LOCALE, pathFor } from "./i18n";

export async function render(url: string): Promise<string> {
  // waits for every lazy page to load, so the HTML holds the real content, not a loading message
  const { prelude } = await prerender(
    <StrictMode>
      <StaticRouter location={url}>
        <AppRoutes />
      </StaticRouter>
    </StrictMode>,
  );
  return new Response(prelude).text();
}
