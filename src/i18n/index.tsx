/**
 * Languages, the way StripDaddy does them: English at /, French at /fr/… (French slugs, fr-CA),
 * Traditional Chinese at /zh/… (Taiwan usage, zh-Hant). Each page is pre-rendered in each language.
 *
 *   const t = useT();
 *   t("Download .cube")                        -> "Télécharger le .cube" on /fr/
 *   t("{n} LUTs ready", { n: 3 })              -> placeholders
 *   tn("Strip them with {app}.", { app: <a/> }) -> React nodes inside a sentence
 *
 * The English text is the key. A missing translation falls back to English, and the i18n test
 * fails the build if any t("…") string in the source has no French or Chinese entry.
 */
import { createContext, Fragment, useContext, type ReactNode } from "react";
import { FR } from "./fr";
import { ZH } from "./zh";

export type Locale = "en" | "fr" | "zh";
export const LOCALES: Locale[] = ["en", "fr", "zh"];
/** The language tag each page declares. */
export const LANG: Record<Locale, string> = { en: "en", fr: "fr-CA", zh: "zh-Hant" };
/** Each language named in itself, for the language menu. */
export const LANG_NAME: Record<Locale, string> = { en: "English", fr: "Français", zh: "繁體中文" };
export const SHORT: Record<Locale, string> = { en: "EN", fr: "FR", zh: "中文" };
export const OG_LOCALE: Record<Locale, string> = { en: "en_CA", fr: "fr_CA", zh: "zh_TW" };

const DICTS: Record<Locale, Record<string, string>> = { en: {}, fr: FR, zh: ZH };

/* ------------------------------ pages ----------------------------------- */

export type PageId = "home" | "editor" | "presets" | "fuji" | "lab" | "library" | "style" | "lut" | "apply" | "profiles" | "projects" | "settings" | "about";

/** URL slug of each page per language. French gets French words; Chinese keeps the English ones. */
export const SLUGS: Record<PageId, Record<Locale, string>> = {
  home: { en: "", fr: "", zh: "" },
  editor: { en: "editor", fr: "editeur", zh: "editor" },
  presets: { en: "presets", fr: "prereglages", zh: "presets" },
  fuji: { en: "fuji", fr: "fuji", zh: "fuji" },
  lab: { en: "lab", fr: "labo", zh: "lab" },
  library: { en: "library", fr: "bibliotheque", zh: "library" },
  style: { en: "copy-style", fr: "copier-un-style", zh: "copy-style" },
  lut: { en: "lut", fr: "lut", zh: "lut" },
  apply: { en: "apply", fr: "appliquer", zh: "apply" },
  profiles: { en: "profiles", fr: "profils", zh: "profiles" },
  projects: { en: "projects", fr: "mes-luts", zh: "projects" },
  settings: { en: "settings", fr: "reglages", zh: "settings" },
  about: { en: "about", fr: "a-propos", zh: "about" },
};

export const PAGE_IDS = Object.keys(SLUGS) as PageId[];

export const pathFor = (page: PageId, l: Locale): string => {
  const prefix = l === "en" ? "" : `/${l}`;
  const slug = SLUGS[page][l];
  return slug ? `${prefix}/${slug}` : prefix ? `${prefix}/` : "/";
};

/** Which page and language a URL path names; unknown pages give page null. */
export function routeFor(pathname: string): { page: PageId | null; locale: Locale } {
  const parts = pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  let locale: Locale = "en";
  if (parts[0] === "fr" || parts[0] === "zh") locale = parts.shift() as Locale;
  const slug = parts.join("/");
  const page = PAGE_IDS.find((p) => SLUGS[p][locale] === slug) ?? null;
  return { page, locale };
}

/* ---------------------------- translation ------------------------------- */

export const LocaleContext = createContext<Locale>("en");
export const useLocale = (): Locale => useContext(LocaleContext);

type Vars = Record<string, string | number>;
const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);

export const translate = (l: Locale, en: string, vars?: Vars): string => fill(DICTS[l][en] ?? en, vars);

export type T = (en: string, vars?: Vars) => string;

/** Marks an English string as a dictionary key where it's defined (lists, config), for t() to translate later. */
export const k = <S extends string>(en: S): S => en;
export function useT(): T {
  const l = useLocale();
  return (en, vars) => translate(l, en, vars);
}

/** A sentence with React nodes in it: tn("Strip them with {app}.", { app: <a>StripDaddy</a> }). */
export function useTn() {
  const l = useLocale();
  return (en: string, nodes: Record<string, ReactNode>, vars?: Vars): ReactNode => {
    const s = fill(DICTS[l][en] ?? en, vars);
    const parts = s.split(/\{(\w+)\}/g);
    return parts.map((p, i) => <Fragment key={i}>{i % 2 ? (nodes[p] ?? `{${p}}`) : p}</Fragment>);
  };
}

/**
 * Messages from the engines (warnings, notes, errors) are written in English with numbers in them.
 * Each dictionary key may hold {placeholders}; a message is matched against the keys as patterns.
 */
const patterns = new Map<Locale, [RegExp, string, string[]][]>();
function patternsFor(l: Locale) {
  let p = patterns.get(l);
  if (!p) {
    p = Object.entries(DICTS[l])
      .filter(([k]) => /\{\w+\}/.test(k))
      .map(([k, v]) => {
        const names: string[] = [];
        const rx = k.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\\?\{(\w+)\\?\}/g, (_, n) => (names.push(n), "(.+?)"));
        return [new RegExp(`^${rx}$`), v, names] as [RegExp, string, string[]];
      });
    patterns.set(l, p);
  }
  return p;
}
export function translateMessage(l: Locale, msg: string): string {
  if (l === "en") return msg;
  const exact = DICTS[l][msg];
  if (exact) return exact;
  for (const [rx, out, names] of patternsFor(l)) {
    const m = msg.match(rx);
    if (m) return fill(out, Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
  }
  return msg;
}
export function useMsg() {
  const l = useLocale();
  return (msg: string) => translateMessage(l, msg);
}

/** Dates and numbers in the page's language. */
export const dateFmt = (l: Locale) =>
  new Intl.DateTimeFormat(LANG[l], { dateStyle: "medium", timeStyle: "short" });
