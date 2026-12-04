import { useMemo } from "react";
import { BUILTINS, MOODS } from "../edit/builtins";
import { neutral, type Edit, type EditParams } from "../edit/model";
import { recipeToLook, STARTERS, type Recipe } from "../fuji/recipe";
import { usePresets, useRecipes } from "../lib/library";
import { useLuts, type SavedLut } from "../lib/store";
import { useT } from "../i18n";
import { Link } from "../i18n/link";
import { Slider } from "./Slider";
import { extFromCube, useLookThumb, type ThumbSource } from "./thumbs";
import { DaddyControls, DaddyRecipes, useDaddy } from "./DaddyRecipes";

type Apply = (look: { kind: "preset" | "recipe"; id: string; name: string; values: Partial<EditParams> }, keepAmount?: boolean) => void;
export type LooksTab = "daddy" | "presets" | "recipes" | "luts";

function Tile({ src, id, name, values, active, onClick, sub, cube }: { src: ThumbSource | null; id: string; name: string; values: Partial<EditParams> | null; active: boolean; onClick: () => void; sub?: string; cube?: string }) {
  const params = useMemo(() => (values ? { ...neutral(), ...values } : neutral()), [values]);
  const ext = useMemo(() => (cube ? extFromCube(id, cube) : null), [cube, id]);
  const url = useLookThumb(src, id, params, ext);
  return (
    <li>
      <button type="button" onClick={onClick} aria-pressed={active} className={`group block w-full rounded-[12px] p-1 text-left transition-colors ${active ? "bg-tint ring-2 ring-[var(--accent-edge)]" : "hover:bg-well"}`}>
        <span className="block aspect-[4/3] overflow-hidden rounded-[9px] bg-well">
          {url && <img src={url} alt="" className="h-full w-full object-cover" />}
        </span>
        <span className="mt-1 block truncate px-0.5 text-[12.5px] font-semibold">{name}</span>
        {sub && <span className="block truncate px-0.5 text-[11.5px] text-ink-3">{sub}</span>}
      </button>
    </li>
  );
}

/** Presets, recipes and LUTs to try on the open photo, each previewed on it. */
export function LooksPanel({ src, edit, onApply, onClear, onAmount, onLut, onLutAmount, tab, setTab }: {
  src: ThumbSource | null;
  edit: Edit;
  onApply: Apply;
  onClear: () => void;
  onAmount: (a: number, commit: boolean) => void;
  onLut: (l: SavedLut | null) => void;
  onLutAmount: (a: number, commit: boolean) => void;
  tab: LooksTab;
  setTab: (t: LooksTab) => void;
}) {
  const t = useT();
  const presets = usePresets();
  const recipes = useRecipes();
  const luts = useLuts();
  const daddy = useDaddy();
  const look = edit.look;
  const recipeValues = (r: Recipe) => recipeToLook(r).values;
  const allRecipes = [...(recipes ?? []).map((r) => ({ id: r.id, recipe: r.recipe })), ...STARTERS.map((r, i) => ({ id: `starter:${i}`, recipe: r }))];

  return (
    <div>
      <div role="tablist" className="grid grid-cols-4 gap-1 rounded-[10px] bg-well p-1 text-[13px] font-semibold">
        {(["daddy", "presets", "recipes", "luts"] as const).map((x) => (
          <button key={x} role="tab" type="button" aria-selected={tab === x} onClick={() => setTab(x)} title={x === "daddy" ? t("Daddy Recipes") : undefined} className={`rounded-lg py-1.5 ${tab === x ? "bg-panel shadow-sm" : "text-ink-2"}`}>
            {x === "daddy" ? t("Daddy") : x === "presets" ? t("Presets") : x === "recipes" ? t("Recipes") : "LUTs"}
          </button>
        ))}
      </div>

      {look && tab !== "luts" && !(tab === "daddy" && look.id.startsWith("daddy:")) && (
        <div className="mt-3 rounded-[12px] border border-rule bg-panel p-3">
          <div className="flex items-center gap-2">
            <p className="m-0 min-w-0 flex-1 truncate text-[13.5px] font-bold">{look.name}</p>
            <button type="button" onClick={onClear} className="min-h-8 text-[12.5px] font-semibold text-ink-3 hover:text-ink hover:underline">
              {t("Remove")}
            </button>
          </div>
          <Slider label={t("Intensity")} value={Math.round(look.amount * 100)} min={0} max={100} neutral={100} onChange={(v) => onAmount(v / 100, false)} onCommit={() => onAmount(look.amount, true)} format={(v) => `${v}%`} />
          {daddy && look.id.startsWith("daddy:") && <DaddyControls films={daddy} id={look.id} src={src} amount={look.amount} onApply={(l, keep) => onApply(l, keep)} />}
          {look.id.startsWith("daddy:") && (
            <button type="button" onClick={() => setTab("daddy")} className="mt-1 text-[12.5px] font-semibold text-link hover:underline">
              {t("More in Daddy Recipes")}
            </button>
          )}
        </div>
      )}
      {tab === "daddy" && <DaddyRecipes src={src} activeId={look?.id} amount={look?.amount ?? 1} onApply={(l, keep) => onApply(l, keep)} onAmount={onAmount} onClear={onClear} />}
      {edit.lut && tab === "luts" && (
        <div className="mt-3 rounded-[12px] border border-rule bg-panel p-3">
          <div className="flex items-center gap-2">
            <p className="m-0 min-w-0 flex-1 truncate text-[13.5px] font-bold">{edit.lut.name}</p>
            <button type="button" onClick={() => onLut(null)} className="min-h-8 text-[12.5px] font-semibold text-ink-3 hover:text-ink hover:underline">
              {t("Remove")}
            </button>
          </div>
          <Slider label={t("Strength")} value={Math.round(edit.lut.amount * 100)} min={0} max={100} neutral={100} onChange={(v) => onLutAmount(v / 100, false)} onCommit={() => onLutAmount(edit.lut!.amount, true)} format={(v) => `${v}%`} />
        </div>
      )}

      {tab === "presets" && (
        <>
          {presets && presets.length > 0 && (
            <>
              <h4 className="mb-1.5 mt-4 text-[12px] font-bold uppercase tracking-wide text-ink-3">{t("My presets")}</h4>
              <ul className="grid grid-cols-2 gap-1.5">
                {presets.map((p) => (
                  <Tile key={p.id} src={src} id={`p:${p.id}:${p.updatedAt}`} name={p.name} values={p.values} active={look?.id === p.id} onClick={() => onApply({ kind: "preset", id: p.id, name: p.name, values: p.values })} />
                ))}
              </ul>
            </>
          )}
          {MOODS.map((mood) => (
            <div key={mood}>
              <h4 className="mb-1.5 mt-4 text-[12px] font-bold uppercase tracking-wide text-ink-3">{t(mood)}</h4>
              <ul className="grid grid-cols-2 gap-1.5">
                {BUILTINS.filter((b) => b.mood === mood).map((b) => (
                  <Tile key={b.id} src={src} id={b.id} name={t(b.name)} values={b.values} active={look?.id === b.id} onClick={() => onApply({ kind: "preset", id: b.id, name: t(b.name), values: b.values })} />
                ))}
              </ul>
            </div>
          ))}
          <p className="mt-4 text-[12.5px] text-ink-3">
            <Link to="presets" className="font-semibold text-link hover:underline">
              {t("Import Lightroom presets in Preset Studio")}
            </Link>
          </p>
        </>
      )}

      {tab === "recipes" && (
        <>
          <p className="mt-3 text-[12.5px] text-ink-3">{t("Fujifilm recipes, approximated: film simulations can't be matched exactly.")}</p>
          <ul className="mt-2 grid grid-cols-2 gap-1.5">
            {allRecipes.map(({ id, recipe }) => (
              <Tile key={id} src={src} id={`r:${id}:${JSON.stringify(recipe).length}`} name={recipe.name} sub={recipe.author === "RAWDaddy" ? t("Starter") : undefined} values={recipeValues(recipe)} active={look?.id === id} onClick={() => onApply({ kind: "recipe", id, name: recipe.name, values: recipeValues(recipe) })} />
            ))}
          </ul>
          <p className="mt-4 text-[12.5px] text-ink-3">
            <Link to="fuji" className="font-semibold text-link hover:underline">
              {t("Build or import recipes in Fuji Studio")}
            </Link>
          </p>
        </>
      )}

      {tab === "luts" && (
        <>
          {luts && luts.length > 0 ? (
            <ul className="mt-3 grid grid-cols-2 gap-1.5">
              {luts.map((l) => (
                <Tile key={l.id} src={src} id={`l:${l.id}`} name={l.name} values={null} cube={l.cube} active={edit.lut?.id === l.id} onClick={() => onLut(l)} />
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-[13px] text-ink-2">{t("No saved LUTs yet. Make one in LUT Studio or import a .cube in My LUTs.")}</p>
          )}
          <p className="mt-3 text-[12.5px] text-ink-3">{t("A LUT is laid over your adjustments, after the colour.")}</p>
        </>
      )}
    </div>
  );
}
