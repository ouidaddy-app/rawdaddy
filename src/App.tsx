import { lazy, type ReactNode } from "react";
import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Home } from "./pages/Home";
import { LOCALES, LocaleContext, PAGE_IDS, SLUGS, useT, type Locale, type PageId } from "./i18n";
import { Link } from "./i18n/link";

const Editor = lazy(() => import("./pages/Editor"));
const Presets = lazy(() => import("./pages/Presets"));
const Fuji = lazy(() => import("./pages/Fuji"));
const Lab = lazy(() => import("./pages/Lab"));
const Library = lazy(() => import("./pages/Library"));
const Style = lazy(() => import("./pages/Style"));
const LutStudio = lazy(() => import("./pages/LutStudio"));
const Apply = lazy(() => import("./pages/Apply"));
const Profiles = lazy(() => import("./pages/Profiles"));
const Projects = lazy(() => import("./pages/Projects"));
const Settings = lazy(() => import("./pages/Settings"));
const About = lazy(() => import("./pages/About"));

const PAGES: Record<Exclude<PageId, "home">, ReactNode> = {
  editor: <Editor />,
  presets: <Presets />,
  fuji: <Fuji />,
  lab: <Lab />,
  library: <Library />,
  style: <Style />,
  lut: <LutStudio />,
  apply: <Apply />,
  profiles: <Profiles />,
  projects: <Projects />,
  settings: <Settings />,
  about: <About />,
};

export function NotFound() {
  const t = useT();
  return (
    <div className="py-20">
      <h1 className="display text-3xl">{t("Nothing here.")}</h1>
      <p className="mt-3 text-ink-2">{t("That page doesn't exist.")}</p>
      <Link to="home" className="btn mt-6">
        {t("Back to the start")}
      </Link>
    </div>
  );
}

function Shell({ locale }: { locale: Locale }) {
  return (
    <LocaleContext.Provider value={locale}>
      <Layout />
    </LocaleContext.Provider>
  );
}

/**
 * The app's pages in each language: English at /, French at /fr/…, Chinese at /zh/….
 * Shared by the browser entry (main.tsx) and the build-time pre-renderer (entry-server.tsx).
 */
export function AppRoutes() {
  return (
    <Routes>
      {LOCALES.map((l) => (
        <Route key={l} path={l === "en" ? "/" : `/${l}`} element={<Shell locale={l} />}>
          <Route index element={<Home />} />
          {PAGE_IDS.filter((p): p is Exclude<PageId, "home"> => p !== "home").map((p) => (
            <Route key={p} path={SLUGS[p][l]} element={PAGES[p]} />
          ))}
          <Route path="*" element={<NotFound />} />
        </Route>
      ))}
    </Routes>
  );
}
