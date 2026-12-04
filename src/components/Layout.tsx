import { Link as RLink, Outlet, useLocation } from "react-router-dom";
import { TipButton, TipSheet } from "./TipSheet";
import { openTip } from "../lib/tip";
import { Suspense, useEffect, useRef } from "react";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { APP_NAME, DONATE_URL, MOTTO, OUI_URL, REPO_URL, STRIP_URL, VERSION } from "../config";
import { useSettings } from "../lib/store";
import { useInstall } from "../lib/install";
import { SITE_URL, metaFor } from "../seo";
import { LANG, LANG_NAME, LOCALES, SHORT, k, pathFor, routeFor, useLocale, useT, type PageId } from "../i18n";
import { Link, NavLink } from "../i18n/link";
import { Icon, type IconName } from "./icons";
import { Logo } from "./Logo";

const TOOLS: { to: PageId; label: string; short: string; icon: IconName }[] = [
  { to: "editor", label: k("Photo Editor"), short: k("Editor"), icon: "edit" },
  { to: "presets", label: k("Preset Studio"), short: k("Presets"), icon: "presets" },
  { to: "fuji", label: k("Fuji Studio"), short: k("Fuji"), icon: "film" },
  { to: "lab", label: k("LUT & Colour Lab"), short: k("LUT Lab"), icon: "lut" },
  { to: "library", label: k("My Library"), short: k("Library"), icon: "library" },
];
const TABS = TOOLS;
/** Pages that live inside a tool area, so its tab stays lit. */
const AREA: Partial<Record<PageId, PageId>> = { lut: "lab", apply: "lab", profiles: "lab", projects: "lab", style: "lab" };

const THEME_COLOR = { light: "#f3f2ee", dark: "#151719" };

/** The same page in another language. */
function Languages() {
  const t = useT();
  const locale = useLocale();
  const { pathname, search } = useLocation();
  const page = routeFor(pathname).page ?? "home";
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    ref.current?.removeAttribute("open");
  }, [pathname]);
  // close on a click elsewhere or Escape
  useEffect(() => {
    const off = (e: Event) => {
      if (ref.current?.open && !(e.target instanceof Node && ref.current.contains(e.target))) ref.current.removeAttribute("open");
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && ref.current?.removeAttribute("open");
    document.addEventListener("click", off);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("click", off);
      document.removeEventListener("keydown", esc);
    };
  }, []);
  return (
    <details ref={ref} className="relative">
      <summary className="topnav-link list-none marker:hidden [&::-webkit-details-marker]:hidden" aria-label={t("Language")}>
        <Icon name="globe" size={18} />
        <span>{SHORT[locale]}</span>
      </summary>
      <ul className="card absolute right-0 z-30 mt-1.5 min-w-40 p-1.5 shadow-[var(--shadow-lg)]" lang="">
        {LOCALES.map((l) => (
          <li key={l}>
            <RLink
              to={pathFor(page, l) + search}
              hrefLang={LANG[l]}
              lang={LANG[l]}
              aria-current={l === locale ? "true" : undefined}
              className={`flex items-center justify-between gap-3 rounded-[10px] px-3 py-2 text-[14.5px] hover:bg-well ${l === locale ? "font-bold" : ""}`}
            >
              {LANG_NAME[l]}
              {l === locale && <span className="text-link">✓</span>}
            </RLink>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function Layout() {
  const t = useT();
  const locale = useLocale();
  const [settings] = useSettings();
  const here = routeFor(useLocation().pathname).page;
  const area = here ? (AREA[here] ?? here) : null;
  const wide = here === "editor";
  const { pathname } = useLocation();
  const inst = useInstall();

  // "system" leaves the theme to the device, as StripDaddy does; a choice in Settings overrides it
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === "system") delete root.dataset.theme;
    else root.dataset.theme = settings.theme;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      const media = m.getAttribute("media") ?? "";
      const own = media.includes("light") ? THEME_COLOR.light : THEME_COLOR.dark;
      m.setAttribute("content", settings.theme === "system" ? own : THEME_COLOR[settings.theme]);
    });
  }, [settings.theme]);

  // braces matter: newer Chrome returns a Promise from scrollTo, which React would treat as a cleanup
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  // keep the tab title, description and canonical link in step when navigating inside the app
  useEffect(() => {
    const { page } = routeFor(pathname);
    const meta = metaFor(page, locale);
    document.documentElement.lang = LANG[locale];
    document.title = meta.title;
    document.querySelector('meta[name="description"]')?.setAttribute("content", meta.description);
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical && page && meta.index) canonical.setAttribute("href", SITE_URL + pathFor(page, locale));
    if (page) {
      for (const l of LOCALES) document.querySelector(`link[rel="alternate"][hreflang="${LANG[l]}"]`)?.setAttribute("href", SITE_URL + pathFor(page, l));
      document.querySelector('link[rel="alternate"][hreflang="x-default"]')?.setAttribute("href", SITE_URL + pathFor(page, "en"));
    }
  }, [pathname, locale]);

  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <div className="flex min-h-dvh flex-col">
          <a
            href="#main"
            className="absolute left-3 top-[-60px] z-[100] rounded-[10px] bg-panel px-3.5 py-2.5 font-semibold text-ink shadow-lg focus:top-2.5"
          >
            {t("Skip to content")}
          </a>
          <header className="topbar">
            <div className="mx-auto flex max-w-[1200px] items-center gap-3 px-3 py-2 sm:px-6 sm:py-2.5">
              <Link to="home" aria-label={t("RAWDaddy, home")} className="inline-flex rounded-[10px]">
                <Logo />
              </Link>
              <nav aria-label={t("Tools")} className="ml-auto hidden items-center gap-0.5 md:flex">
                {TOOLS.map((tool) => (
                  <Link key={tool.to} to={tool.to} className="topnav-link" aria-current={area === tool.to ? "page" : undefined}>
                    <span className="hidden lg:inline">{t(tool.label)}</span>
                    <span className="lg:hidden">{t(tool.short)}</span>
                  </Link>
                ))}
              </nav>
              <div className="ml-auto flex items-center gap-0.5 md:ml-1">
                {inst.mode === "prompt" && (
                  <button type="button" onClick={inst.install} className="topnav-link">
                    <Icon name="install" size={18} />
                    <span className="hidden sm:inline">{t("Install")}</span>
                  </button>
                )}
                <TipButton onClick={openTip} />
                <Languages />
                <NavLink to="settings" className="topnav-link" aria-label={t("Settings")}>
                  <Icon name="settings" size={18} />
                  <span className="hidden xl:inline">{t("Settings")}</span>
                </NavLink>
              </div>
            </div>
          </header>

          <TipSheet />
          <main id="main" className={`mx-auto w-full flex-1 ${wide ? "max-w-[1680px] px-2 pb-6 pt-2 sm:px-4 sm:pt-3" : "max-w-[1200px] px-4 pb-12 pt-5 sm:px-6 sm:pt-7"}`}>
            <Suspense fallback={<p className="py-20 text-ink-3">{t("Loading…")}</p>}>
              <Outlet />
            </Suspense>
          </main>

          <footer className="site-foot pb-24 md:pb-0">
            <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-7 gap-y-3.5 px-4 pb-8 pt-6 sm:px-6">
              <div className="flex items-center gap-3">
                <Logo small />
                <span className="font-semibold text-ink-2">{t(MOTTO)}</span>
              </div>
              <nav aria-label={t("Footer")} className="foot-links flex flex-wrap items-center gap-x-5 gap-y-1 md:ml-auto">
                <Link to="about">{t("About")}</Link>
                <a href={STRIP_URL} rel="noopener" className="inline-flex items-baseline gap-[0.4em]" aria-label={t("Blur, resize and clean photos with StripDaddy")}>
                  <span>{t("Before you post")}</span> <Logo first="Strip" small oui />
                </a>
                <a href={REPO_URL} rel="noreferrer noopener">
                  {t("Source code")}
                </a>
                {DONATE_URL && (
                  <button type="button" onClick={openTip} className="cursor-pointer">
                    {t("Tip {app}", { app: APP_NAME })} ♥
                  </button>
                )}
                <a href={OUI_URL} rel="noopener" className="inline-flex items-baseline gap-[0.4em]" aria-label={t("More apps from OuiDaddy")}>
                  <span>{t("More apps from")}</span> <Logo first="Oui" small oui />
                </a>
              </nav>
              <p className="w-full text-[13px] text-ink-3">v{VERSION} · {t("everything runs in this tab, nothing is uploaded")}</p>
            </div>
          </footer>

          <nav
            aria-label={t("Tools")}
            className="topbar fixed inset-x-0 bottom-0 top-auto z-20 grid grid-cols-5 border-b-0 border-t border-rule pb-[env(safe-area-inset-bottom)] pt-0 md:hidden"
          >
            {TABS.map((tab) => (
              <Link
                key={tab.to}
                to={tab.to}
                aria-current={area === tab.to ? "page" : undefined}
                className={`flex min-w-0 flex-col items-center gap-1 px-0.5 py-2.5 text-center text-[11px] font-semibold leading-tight ${area === tab.to ? "text-link" : "text-ink-3"}`}
              >
                <Icon name={tab.icon} size={22} />
                <span className="max-w-full truncate">{t(tab.short)}</span>
              </Link>
            ))}
          </nav>
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}
