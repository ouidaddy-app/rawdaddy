import { useMemo } from "react";
import { recipeFromLut, type Recipe } from "../engine/recipe";
import { useT } from "../i18n";

const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);

/** Fujifilm in-camera settings that get close to a LUT: a starting point, said plainly. */
export function RecipeCard({ lut, n }: { lut: ArrayLike<number>; n: number }) {
  const t = useT();
  const r: Recipe = useMemo(() => recipeFromLut(lut, n), [lut, n]);
  const why: Record<Recipe["why"], string> = {
    mono: t("The look is black and white."),
    muted: t("Muted colour with firm contrast."),
    "warm-muted": t("Muted, warm colour."),
    flat: t("Muted colour and soft, flat contrast."),
    vivid: t("Strong, saturated colour."),
    soft: t("Natural colour with soft contrast."),
    neutral: t("Natural colour and contrast."),
  };
  const rows: [string, string][] = [
    [t("Film simulation"), r.sim + (r.toned ? ` (${r.toned === "warm" ? t("warm tone") : t("cool tone")})` : "")],
    [t("White balance shift"), r.sim === "Acros" ? t("not used") : `R ${sign(r.wbRed)}, B ${sign(r.wbBlue)}`],
    [t("Highlight"), sign(r.highlight)],
    [t("Shadow"), sign(r.shadow)],
    [t("Color"), r.sim === "Acros" ? t("not used") : sign(r.color)],
  ];
  return (
    <div className="mt-4 rounded-xl border border-rule bg-well p-4">
      <p className="m-0 text-[14.5px] font-bold">{t("Fujifilm recipe: a starting point")}</p>
      <p className="mt-1 text-[13.5px] text-ink-2">
        {why[r.why]} {t("Set these on the camera, then fine-tune by eye: a LUT and a film simulation never match exactly.")}
      </p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-[14px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-2">{k}</dt>
            <dd className="num m-0 font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-3 space-y-1 pl-4 text-[13px] text-ink-3 [list-style:disc]">
        {r.fadedBlacks && <li>{t("The look lifts its blacks, which the camera can't do. Shadow −2 gets closest.")}</li>}
        <li>{t("Grain, clarity and dynamic range aren't in a LUT: choose them to taste.")}</li>
      </ul>
    </div>
  );
}
