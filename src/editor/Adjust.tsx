import { useState } from "react";
import { aspectRatio, fitCrop, turned } from "../edit/geometry";
import { BAND_HUES, changedKeys, GROUPS, neutral, type Aspect, type EditParams, type Group, type ParamKey, type Point } from "../edit/model";
import { k, useT } from "../i18n";
import { Icon } from "../components/icons";
import { CurveEditor } from "./CurveEditor";
import { Section, Slider } from "./Slider";

export type Set = <K extends ParamKey>(key: K, value: EditParams[K]) => void;
export interface PanelProps {
  p: EditParams;
  set: Set;
  commit: () => void;
}

export const BAND_LABELS = [k("Red"), k("Orange"), k("Yellow"), k("Green"), k("Aqua"), k("Blue"), k("Purple"), k("Magenta")];
const hsl = (h: number, s = 80, l = 50) => `hsl(${h} ${s}% ${l}%)`;
export const TEMP = "linear-gradient(90deg,#3f78d6,#c9ccd1 50%,#e2b23a)";
export const TINT = "linear-gradient(90deg,#3fae5a,#c9ccd1 50%,#c84fbf)";
const HUE_TRACK = "linear-gradient(90deg,hsl(0 80% 55%),hsl(60 80% 55%),hsl(120 80% 45%),hsl(180 80% 45%),hsl(240 80% 60%),hsl(300 80% 55%),hsl(360 80% 55%))";

export const PANEL_IDS = ["light", "color", "mixer", "curve", "grading", "effects", "detail", "geometry"] as const;
export type PanelId = (typeof PANEL_IDS)[number];
export const PANEL_LABEL: Record<PanelId, string> = {
  light: k("Light"),
  color: k("Colour"),
  mixer: k("Colour mixer"),
  curve: k("Curve"),
  grading: k("Colour grading"),
  effects: k("Effects"),
  detail: k("Detail"),
  geometry: k("Crop & rotate"),
};
const PANEL_GROUPS: Record<PanelId, Group[]> = {
  light: ["tone"],
  color: ["wb", "presence"],
  mixer: ["color"],
  curve: ["curves"],
  grading: ["grading"],
  effects: ["effects"],
  detail: ["detail"],
  geometry: ["geometry"],
};
/** Whether a panel has any adjustment in it (for the dot next to its name). */
// noise reduction is in the RAW development section, not the Detail panel
const ELSEWHERE = new Set(["noise", "colorNoise"]);
export const panelChanged = (id: PanelId, p: EditParams) =>
  changedKeys(Object.fromEntries(PANEL_GROUPS[id].flatMap((g) => GROUPS[g]).filter((key) => !ELSEWHERE.has(key)).map((key) => [key, p[key]]))).length > 0;

export function LightPanel({ p, set, commit }: PanelProps) {
  const t = useT();
  return (
    <>
      <Slider label={t("Exposure")} value={p.exposure} min={-5} max={5} step={0.05} onChange={(v) => set("exposure", v)} onCommit={commit} format={(v) => (v > 0 ? "+" : "") + v.toFixed(2)} />
      <Slider label={t("Contrast")} value={p.contrast} min={-100} max={100} onChange={(v) => set("contrast", v)} onCommit={commit} />
      <Slider label={t("Highlights")} value={p.highlights} min={-100} max={100} onChange={(v) => set("highlights", v)} onCommit={commit} />
      <Slider label={t("Shadows")} value={p.shadows} min={-100} max={100} onChange={(v) => set("shadows", v)} onCommit={commit} />
      <Slider label={t("Whites")} value={p.whites} min={-100} max={100} onChange={(v) => set("whites", v)} onCommit={commit} />
      <Slider label={t("Blacks")} value={p.blacks} min={-100} max={100} onChange={(v) => set("blacks", v)} onCommit={commit} />
    </>
  );
}

export function ColorPanel({ p, set, commit }: PanelProps) {
  const t = useT();
  return (
    <>
      <Slider label={t("Temperature")} value={p.temp} min={-100} max={100} onChange={(v) => set("temp", v)} onCommit={commit} track={TEMP} />
      <Slider label={t("Tint")} value={p.tint} min={-100} max={100} onChange={(v) => set("tint", v)} onCommit={commit} track={TINT} />
      <div className="my-2 border-t border-rule" />
      <Slider label={t("Vibrance")} value={p.vibrance} min={-100} max={100} onChange={(v) => set("vibrance", v)} onCommit={commit} />
      <Slider label={t("Saturation")} value={p.saturation} min={-100} max={100} onChange={(v) => set("saturation", v)} onCommit={commit} />
      <Slider label={t("Clarity")} value={p.clarity} min={-100} max={100} onChange={(v) => set("clarity", v)} onCommit={commit} />
    </>
  );
}

export function MixerPanel({ p, set, commit }: PanelProps) {
  const t = useT();
  const [tab, setTab] = useState<"hue" | "sat" | "lum">("hue");
  const arr = p.mono ? p.grayMix : p[tab];
  const key: ParamKey = p.mono ? "grayMix" : tab;
  const setBand = (i: number, v: number) => set(key, arr.map((x, j) => (j === i ? v : x)) as never);
  return (
    <>
      <label className="flex min-h-10 items-center gap-2.5 text-[14px] font-semibold">
        <input
          type="checkbox"
          checked={p.mono}
          onChange={(e) => {
            set("mono", e.target.checked);
            commit();
          }}
          className="h-4 w-4 accent-[var(--link)]"
        />
        {t("Black and white")}
      </label>
      {!p.mono && (
        <div role="tablist" className="mb-2 mt-1 grid grid-cols-3 gap-1 rounded-[10px] bg-well p-1 text-[13px] font-semibold">
          {(["hue", "sat", "lum"] as const).map((x) => (
            <button key={x} role="tab" type="button" aria-selected={tab === x} onClick={() => setTab(x)} className={`rounded-lg py-1.5 ${tab === x ? "bg-panel shadow-sm" : "text-ink-2"}`}>
              {x === "hue" ? t("Hue") : x === "sat" ? t("Saturation") : t("Luminance")}
            </button>
          ))}
        </div>
      )}
      {p.mono && <p className="mb-1 text-[13px] text-ink-3">{t("How bright each colour becomes in black and white.")}</p>}
      {BAND_LABELS.map((b, i) => {
        const h = BAND_HUES[i];
        const track = p.mono
          ? `linear-gradient(90deg,#111,${hsl(h, 60, 50)},#eee)`
          : tab === "hue"
            ? `linear-gradient(90deg,${hsl(h - 30)},${hsl(h)},${hsl(h + 30)})`
            : tab === "sat"
              ? `linear-gradient(90deg,hsl(${h} 0% 55%),${hsl(h, 95)})`
              : `linear-gradient(90deg,${hsl(h, 70, 18)},${hsl(h)},${hsl(h, 70, 85)})`;
        return <Slider key={b} label={t(b)} value={arr[i]} min={-100} max={100} onChange={(v) => setBand(i, v)} onCommit={commit} track={track} />;
      })}
    </>
  );
}

export function CurvePanel({ p, set, commit }: PanelProps) {
  const t = useT();
  const [ch, setCh] = useState<"curve" | "curveR" | "curveG" | "curveB">("curve");
  const colors = { curve: "var(--text)", curveR: "#d23b2f", curveG: "#2f9e47", curveB: "#3369d6" };
  const pc = p.parametric;
  const setPar = (patch: Partial<EditParams["parametric"]>) => set("parametric", { ...pc, ...patch });
  return (
    <>
      <div role="tablist" className="mb-2 grid grid-cols-4 gap-1 rounded-[10px] bg-well p-1 text-[13px] font-semibold">
        {(["curve", "curveR", "curveG", "curveB"] as const).map((c) => (
          <button key={c} role="tab" type="button" aria-selected={ch === c} onClick={() => setCh(c)} className={`rounded-lg py-1.5 ${ch === c ? "bg-panel shadow-sm" : "text-ink-2"}`} style={{ color: ch === c && c !== "curve" ? colors[c] : undefined }}>
            {c === "curve" ? "RGB" : c.slice(-1)}
          </button>
        ))}
      </div>
      <CurveEditor points={p[ch]} onChange={(v: Point[]) => set(ch, v)} onCommit={commit} color={colors[ch]} />
      <button type="button" className="mt-1 min-h-9 text-[13px] font-semibold text-link hover:underline" onClick={() => (set(ch, neutral()[ch]), commit())}>
        {t("Reset this curve")}
      </button>
      <p className="mb-1 mt-3 text-[13px] font-semibold text-ink-2">{t("Regions")}</p>
      <Slider label={t("Highlights")} value={pc.highlights} min={-100} max={100} onChange={(v) => setPar({ highlights: v })} onCommit={commit} />
      <Slider label={t("Lights")} value={pc.lights} min={-100} max={100} onChange={(v) => setPar({ lights: v })} onCommit={commit} />
      <Slider label={t("Darks")} value={pc.darks} min={-100} max={100} onChange={(v) => setPar({ darks: v })} onCommit={commit} />
      <Slider label={t("Shadows")} value={pc.shadows} min={-100} max={100} onChange={(v) => setPar({ shadows: v })} onCommit={commit} />
    </>
  );
}

export function GradingPanel({ p, set, commit }: PanelProps) {
  const t = useT();
  const g = p.grade;
  const [zone, setZone] = useState<"shadows" | "midtones" | "highlights" | "global">("shadows");
  const z = g[zone];
  const setZ = (patch: Partial<typeof z>) => set("grade", { ...g, [zone]: { ...z, ...patch } });
  const names = { shadows: t("Shadows"), midtones: t("Midtones"), highlights: t("Highlights"), global: t("Global") };
  return (
    <>
      <div role="tablist" className="mb-2 grid grid-cols-4 gap-1 rounded-[10px] bg-well p-1 text-[12.5px] font-semibold">
        {(["shadows", "midtones", "highlights", "global"] as const).map((x) => (
          <button key={x} role="tab" type="button" aria-selected={zone === x} onClick={() => setZone(x)} className={`flex items-center justify-center gap-1 rounded-lg py-1.5 ${zone === x ? "bg-panel shadow-sm" : "text-ink-2"}`}>
            <span className="h-2 w-2 rounded-full" style={{ background: g[x].s ? hsl(g[x].h, 70, 55) : "var(--line-strong)" }} aria-hidden />
            {names[x]}
          </button>
        ))}
      </div>
      <Slider label={t("Hue")} value={z.h} min={0} max={359} neutral={z.h} onChange={(v) => setZ({ h: v })} onCommit={commit} track={HUE_TRACK} format={(v) => `${Math.round(v)}°`} />
      <Slider label={t("Saturation")} value={z.s} min={0} max={100} onChange={(v) => setZ({ s: v })} onCommit={commit} track={`linear-gradient(90deg,hsl(${z.h} 0% 55%),${hsl(z.h, 90)})`} />
      <Slider label={t("Luminance")} value={z.l} min={-100} max={100} onChange={(v) => setZ({ l: v })} onCommit={commit} />
      <div className="my-2 border-t border-rule" />
      <Slider label={t("Blending")} value={g.blending} min={0} max={100} neutral={50} onChange={(v) => set("grade", { ...g, blending: v })} onCommit={commit} />
      <Slider label={t("Balance")} value={g.balance} min={-100} max={100} onChange={(v) => set("grade", { ...g, balance: v })} onCommit={commit} />
    </>
  );
}

export function EffectsPanel({ p, set, commit }: PanelProps) {
  const t = useT();
  const v = p.vignette, gr = p.grain;
  return (
    <>
      <p className="mb-0.5 mt-1 text-[13px] font-semibold text-ink-2">{t("Vignette")}</p>
      <Slider label={t("Amount")} value={v.amount} min={-100} max={100} onChange={(x) => set("vignette", { ...v, amount: x })} onCommit={commit} />
      <Slider label={t("Midpoint")} value={v.midpoint} min={0} max={100} neutral={50} onChange={(x) => set("vignette", { ...v, midpoint: x })} onCommit={commit} />
      <Slider label={t("Feather")} value={v.feather} min={0} max={100} neutral={50} onChange={(x) => set("vignette", { ...v, feather: x })} onCommit={commit} />
      <p className="mb-0.5 mt-3 text-[13px] font-semibold text-ink-2">{t("Grain")}</p>
      <Slider label={t("Amount")} value={gr.amount} min={0} max={100} onChange={(x) => set("grain", { ...gr, amount: x })} onCommit={commit} />
      <Slider label={t("Size")} value={gr.size} min={0} max={100} neutral={25} onChange={(x) => set("grain", { ...gr, size: x })} onCommit={commit} />
      <Slider label={t("Roughness")} value={gr.roughness} min={0} max={100} neutral={50} onChange={(x) => set("grain", { ...gr, roughness: x })} onCommit={commit} />
    </>
  );
}

export function DetailPanel({ p, set, commit }: PanelProps) {
  const t = useT();
  return (
    <>
      <Slider label={t("Sharpening")} value={p.sharpness} min={0} max={150} onChange={(v) => set("sharpness", v)} onCommit={commit} />
      <p className="text-[12.5px] text-ink-3">{t("Judge sharpening at 100% zoom.")}</p>
    </>
  );
}

const ASPECTS: [Aspect, string][] = [
  ["original", k("Original")],
  ["free", k("Free")],
  ["1:1", "1:1"],
  ["4:5", "4:5"],
  ["3:2", "3:2"],
  ["2:3", "2:3"],
  ["16:9", "16:9"],
  ["9:16", "9:16"],
];

export function GeometryPanel({ p, set, commit, width, height, cropping, onCrop }: PanelProps & { width: number; height: number; cropping: boolean; onCrop: (on: boolean) => void }) {
  const t = useT();
  const [W, H] = turned(width, height, p.rotate);
  const setAspect = (a: Aspect) => {
    set("aspect", a);
    set("crop", fitCrop(a === "free" ? p.crop : { x: 0, y: 0, w: 1, h: 1 }, aspectRatio(a, W, H), W, H));
    commit();
  };
  const turn = (d: 90 | -90) => {
    const r = (((p.rotate + d) % 360) + 360) % 360;
    set("rotate", r as EditParams["rotate"]);
    const [W2, H2] = turned(width, height, r);
    set("crop", fitCrop({ x: 0, y: 0, w: 1, h: 1 }, aspectRatio(p.aspect, W2, H2), W2, H2));
    commit();
  };
  return (
    <>
      <button type="button" className={`btn sm w-full ${cropping ? "" : "ghost"}`} onClick={() => onCrop(!cropping)} aria-pressed={cropping}>
        <Icon name="crop" size={16} />
        {cropping ? t("Done cropping") : t("Crop")}
      </button>
      <label className="mt-3 block text-[13px] font-semibold text-ink-2" htmlFor="aspect">
        {t("Aspect ratio")}
      </label>
      <select id="aspect" value={p.aspect} onChange={(e) => setAspect(e.target.value as Aspect)} className="mt-1 w-full rounded-[10px] border border-rule bg-well px-2.5 py-2 text-[14px]">
        {ASPECTS.map(([a, l]) => (
          <option key={a} value={a}>
            {a === "original" || a === "free" ? t(l) : l}
          </option>
        ))}
      </select>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <button type="button" className="btn ghost sm" onClick={() => turn(-90)} aria-label={t("Rotate left")} title={t("Rotate left")}>
          <Icon name="rotate" size={16} className="-scale-x-100" />
        </button>
        <button type="button" className="btn ghost sm" onClick={() => turn(90)} aria-label={t("Rotate right")} title={t("Rotate right")}>
          <Icon name="rotate" size={16} />
        </button>
        <button type="button" className={`btn sm ${p.flipH ? "" : "ghost"}`} onClick={() => (set("flipH", !p.flipH), commit())} aria-pressed={p.flipH} aria-label={t("Flip")} title={t("Flip")}>
          <Icon name="flip" size={16} />
        </button>
      </div>
      <div className="mt-2">
        <Slider label={t("Straighten")} value={p.straighten} min={-45} max={45} step={0.1} onChange={(v) => set("straighten", v)} onCommit={commit} format={(v) => `${v.toFixed(1)}°`} />
      </div>
      <button
        type="button"
        className="mt-1 min-h-9 text-[13px] font-semibold text-link hover:underline"
        onClick={() => {
          const n = neutral();
          for (const key of GROUPS.geometry) set(key, n[key] as never);
          commit();
        }}
      >
        {t("Reset crop and rotation")}
      </button>
    </>
  );
}

export { Section };
