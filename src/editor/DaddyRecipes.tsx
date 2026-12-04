import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, m } from "motion/react";
import { autoStep, filmThumb, KIND_ORDER, loadDaddy, lookId, lookTitle, medianBrightness, parseLookId, stepLabel, stepValues, type DaddyFilm, type DaddyKind, type DaddyLook, type Step } from "../edit/daddy";
import type { EditParams } from "../edit/model";
import { k, useT } from "../i18n";
import { useLookThumb, type ThumbSource } from "./thumbs";
import { Slider } from "./Slider";

export type DaddyApply = (look: { kind: "preset"; id: string; name: string; values: Partial<EditParams> }, keepAmount: boolean) => void;

export const KIND_LABEL: Record<DaddyKind, string> = {
  remington: "RemingtonX16",
  negative: k("Colour negative"),
  slide: k("Slide"),
  bw: k("Black & white"),
  instant: k("Instant"),
  pushed: k("Pushed & pulled"),
  xp: k("Cross-processed"),
};

/** Daddy Recipes, loaded once. */
export function useDaddy(): DaddyFilm[] | null {
  const [films, setFilms] = useState<DaddyFilm[] | null>(null);
  useEffect(() => {
    let live = true;
    loadDaddy().then((f) => live && setFilms(f), () => live && setFilms([]));
    return () => {
      live = false;
    };
  }, []);
  return films;
}

/** How bright the open photo is (for the auto step), measured once per photo. */
function useMedian(src: ThumbSource | null): number {
  return useMemo(() => (src ? medianBrightness(src.canvas) : 0.45), [src?.key]); // eslint-disable-line react-hooks/exhaustive-deps
}

function FilmTile({ src, film, active, onClick }: { src: ThumbSource | null; film: DaddyFilm; active: boolean; onClick: () => void }) {
  const t = useT();
  const params = useMemo(() => filmThumb(film), [film]);
  const url = useLookThumb(src, `daddy:${film.id}`, params);
  const versions = film.looks.length;
  return (
    <li>
      <button type="button" onClick={onClick} aria-pressed={active} className={`group block w-full rounded-[12px] p-1 text-left transition-colors ${active ? "bg-tint ring-2 ring-[var(--accent-edge)]" : "hover:bg-well"}`}>
        <span className="block aspect-[4/3] overflow-hidden rounded-[9px] bg-well">{url && <img src={url} alt="" className="h-full w-full object-cover" />}</span>
        <span className="mt-1 block truncate px-0.5 text-[12.5px] font-semibold">{film.name.replace(/^RemingtonX16 /, "")}</span>
        <span className="block truncate px-0.5 text-[11.5px] text-ink-3">{versions === 1 ? t("1 version") : t("{n} versions", { n: versions })}</span>
      </button>
    </li>
  );
}

/** The chosen film's versions and exposure steps (shown in the look card). */
export function DaddyControls({ films, id, src, amount, onApply }: { films: DaddyFilm[]; id: string; src: ThumbSource | null; amount: number; onApply: DaddyApply }) {
  const t = useT();
  const median = useMedian(src);
  const name = useId();
  const cur = parseLookId(films, id);
  if (!cur) return null;
  const { film, look, step } = cur;
  const go = (l: DaddyLook, s: Step) => onApply({ kind: "preset", id: lookId(film, l, s), name: lookTitle(film, l, s, t("Standard")), values: stepValues(film, l, s) }, amount > 0);
  const suggested = autoStep(look, median);
  const steps = look.steps.map((s) => s.step);
  const move = (dir: number) => {
    const i = steps.indexOf(step) + dir;
    if (i >= 0 && i < steps.length) go(look, steps[i]);
  };
  return (
    <div className="mt-2 grid gap-2.5">
      {film.looks.length > 1 && (
        <div role="radiogroup" aria-label={t("Version")} className="flex flex-wrap gap-1.5">
          {film.looks.map((l) => {
            const on = l === look;
            return (
              <button
                key={l.name}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => go(l, l.steps.some((s) => s.step === step) ? step : autoStep(l, median))}
                className={`min-h-8 rounded-full border px-3 text-[12.5px] font-semibold transition-colors ${on ? "border-[var(--accent-edge)] bg-tint text-ink" : "border-rule text-ink-2 hover:bg-well"}`}
              >
                {l.name || t("Standard")}
              </button>
            );
          })}
        </div>
      )}
      {steps.length > 1 && (
        <div>
          <p className="m-0 mb-1 flex items-baseline justify-between text-[12.5px] font-semibold text-ink-2">
            {t("Exposure")}
            <span className="font-normal text-ink-3">{step === suggested ? t("Suits this photo") : t("Suggested: {step}", { step: stepLabel(suggested) })}</span>
          </p>
          <LayoutGroup id={name}>
            <div
              role="radiogroup"
              aria-label={t("Exposure step: − for brighter photos, + for darker ones")}
              className="grid gap-0.5 rounded-[10px] bg-well p-0.5"
              style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  e.preventDefault();
                  move(e.key === "ArrowLeft" ? -1 : 1);
                }
              }}
            >
              {steps.map((s) => {
                const on = s === step;
                return (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={on ? 0 : -1}
                    aria-label={s === "0" ? t("Normal") : stepLabel(s)}
                    onClick={() => go(look, s)}
                    className="relative min-h-9 rounded-[8px] text-[13px] font-bold tracking-tight"
                  >
                    {on && <m.span layoutId="daddy-step" className="absolute inset-0 rounded-[8px] bg-panel shadow-sm" transition={{ type: "spring", stiffness: 520, damping: 38 }} />}
                    <span className={`relative ${on ? "text-ink" : "text-ink-2"}`}>{s === "0" ? "0" : stepLabel(s).replace(/ /g, "")}</span>
                    {s === suggested && <span aria-hidden className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[var(--accent-edge)]" />}
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        </div>
      )}
    </div>
  );
}

/** Scroll the nearest scrolling column (not the page) so an element shows. */
function reveal(el: HTMLElement | null) {
  let p = el?.parentElement ?? null;
  while (p && !(p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
  if (!el || !p) return;
  const a = el.getBoundingClientRect(), b = p.getBoundingClientRect();
  if (a.bottom > b.bottom - 8) p.scrollBy({ top: Math.min(a.top - b.top - 8, a.bottom - b.bottom + 8), behavior: "smooth" });
  else if (a.top < b.top + 8) p.scrollBy({ top: a.top - b.top - 8, behavior: "smooth" });
}

/** The Daddy Recipes tab: films grouped by kind, each previewed on the open photo; the chosen
 * film opens its versions, exposure steps and intensity right under its tile. */
export function DaddyRecipes({ src, activeId, amount, onApply, onAmount, onClear }: { src: ThumbSource | null; activeId: string | undefined; amount: number; onApply: DaddyApply; onAmount: (a: number, commit: boolean) => void; onClear: () => void }) {
  const t = useT();
  const films = useDaddy();
  const median = useMedian(src);
  const [kind, setKind] = useState<DaddyKind | "all">("all");
  const [q, setQ] = useState("");
  const panel = useRef<HTMLLIElement>(null);
  const active = films ? parseLookId(films, activeId) : null;
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (films ?? []).filter((f) => (kind === "all" || f.kind === kind) && words.every((w) => f.name.toLowerCase().includes(w) || t(KIND_LABEL[f.kind]).toLowerCase().includes(w)));
  }, [films, kind, q, t]);
  const activeFilm = active?.film;
  useEffect(() => {
    const id = setTimeout(() => reveal(panel.current), 280);
    return () => clearTimeout(id);
  }, [activeFilm]);
  if (!films) return <p className="mt-3 text-[13px] text-ink-3">{t("Loading…")}</p>;
  if (!films.length)
    return <p className="mt-3 text-[13px] leading-relaxed text-ink-3">{t("Daddy Recipes aren't included in this build. They're © RemingtonX16 and come with RAWDaddy at raw.ouidaddy.app.")}</p>;
  const pick = (f: DaddyFilm) => {
    if (f === activeFilm) return;
    const l = f.looks[0], s = autoStep(l, median);
    onApply({ kind: "preset", id: lookId(f, l, s), name: lookTitle(f, l, s, t("Standard")), values: stepValues(f, l, s) }, false);
  };
  const controls = active && (
    <div className="rounded-[12px] border border-rule bg-panel p-3">
      <div className="flex items-center gap-2">
        <p className="m-0 min-w-0 flex-1 text-[13.5px] font-bold leading-snug">{lookTitle(active.film, active.look, active.step, t("Standard"))}</p>
        <button type="button" onClick={onClear} className="min-h-8 text-[12.5px] font-semibold text-ink-3 hover:text-ink hover:underline">
          {t("Remove")}
        </button>
      </div>
      <DaddyControls films={films} id={activeId!} src={src} amount={amount} onApply={onApply} />
      <Slider label={t("Intensity")} value={Math.round(amount * 100)} min={0} max={100} neutral={100} onChange={(v) => onAmount(v / 100, false)} onCommit={() => onAmount(amount, true)} format={(v) => `${v}%`} />
    </div>
  );
  const inList = !!activeFilm && shown.includes(activeFilm);
  const groups = kind === "all" && !q ? KIND_ORDER.map((x) => [x, shown.filter((f) => f.kind === x)] as const).filter(([, l]) => l.length) : [[kind, shown] as const];
  return (
    <div>
      {active && !inList && <div className="mt-3">{controls}</div>}
      <p className="mt-3 text-[12.5px] text-ink-3">{t("RAWDaddy's film looks. Pick a film, then a version and the exposure step: − for brighter photos, + for darker ones. It starts on the step that suits your photo.")}</p>
      <div className="-mx-1 mt-2 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {(["all", ...KIND_ORDER] as const).map((x) => (
          <button
            key={x}
            type="button"
            aria-pressed={kind === x}
            onClick={() => setKind(x)}
            className={`min-h-8 shrink-0 rounded-full border px-3 text-[12.5px] font-semibold ${kind === x ? "border-[var(--accent-edge)] bg-tint" : "border-rule text-ink-2 hover:bg-well"}`}
          >
            {x === "all" ? t("All") : t(KIND_LABEL[x])}
          </button>
        ))}
      </div>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("Search films")}
        aria-label={t("Search films")}
        className="mt-2 w-full rounded-[10px] border border-rule bg-panel px-3 py-2 text-[14px]"
      />
      {groups.map(([g, list]) => {
        // the chosen film's controls open after its row (two tiles a row)
        const at = activeFilm ? list.indexOf(activeFilm) : -1;
        const after = at < 0 ? -1 : Math.min(list.length - 1, at | 1);
        return (
          <div key={g}>
            {groups.length > 1 || kind !== "all" ? <h4 className="mb-1.5 mt-4 text-[12px] font-bold uppercase tracking-wide text-ink-3">{g === "all" ? t("All") : t(KIND_LABEL[g])}</h4> : <div className="mt-3" />}
            <ul className="grid grid-cols-2 gap-1.5">
              {list.map((f, i) => (
                <Fragment key={f.id}>
                  <FilmTile src={src} film={f} active={activeFilm === f} onClick={() => pick(f)} />
                  {i === after && (
                    <AnimatePresence initial>
                      <m.li
                        key={activeFilm!.id}
                        ref={panel}
                        className="col-span-2 overflow-hidden"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        transition={{ type: "spring", stiffness: 420, damping: 38 }}
                      >
                        <div className="pb-1 pt-0.5">{controls}</div>
                      </m.li>
                    </AnimatePresence>
                  )}
                </Fragment>
              ))}
            </ul>
          </div>
        );
      })}
      {!shown.length && <p className="mt-3 text-[13px] text-ink-2">{t("No film matches.")}</p>}
      <p className="mt-4 text-[12.5px] text-ink-3">{t("{films} films, {looks} versions.", { films: films.length, looks: films.reduce((n, f) => n + f.looks.length, 0) })}</p>
    </div>
  );
}
