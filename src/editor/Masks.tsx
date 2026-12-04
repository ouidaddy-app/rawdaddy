import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { applyRanges, brushRadius, frameAspect, LOCAL_KEYS, maskWeights, newMask, type LocalKey, type Mask, type Stroke } from "../edit/masks";
import type { Crop } from "../edit/model";
import { Icon, type IconName } from "../components/icons";
import { k, useT } from "../i18n";
import { TEMP, TINT } from "./Adjust";
import { Slider } from "./Slider";
import { Tip } from "../components/Tip";

const LOCAL_LABEL: Record<LocalKey, string> = {
  exposure: k("Exposure"),
  contrast: k("Contrast"),
  highlights: k("Highlights"),
  shadows: k("Shadows"),
  temp: k("Temperature"),
  tint: k("Tint"),
  saturation: k("Saturation"),
};
const KIND_ICON: Record<Mask["kind"], IconName> = { linear: "linear", radial: "radial", brush: "brush", range: "drop" };

/** What the pointer does on the photo while a mask is selected. */
export interface BrushState {
  mode: "off" | "add" | "erase";
  /** 1..100, see brushRadius */
  size: number;
  feather: number;
}
export const DEFAULT_BRUSH: BrushState = { mode: "off", size: 35, feather: 60 };

/** An Oklab colour as CSS, for the swatch. */
function swatch(L: number, a: number, b: number) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s];
  const g = lin.map((v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))));
  return `rgb(${g.join(" ")})`;
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string, IconName?][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className={`grid gap-1 rounded-[10px] bg-well p-1 text-[13px] font-semibold`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([v, l, icon]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg ${value === v ? "bg-panel shadow-sm" : "text-ink-2"}`}>
          {icon && <Icon name={icon} size={15} />}
          {l}
        </button>
      ))}
    </div>
  );
}

/** The Masks panel: add a mask, pick one, set its adjustments, brush and ranges. Drawing happens on the photo (MaskOverlay). */
export function MasksPanel({
  masks,
  selected,
  onSelect,
  onChange,
  commit,
  brush,
  setBrush,
  picking,
  setPicking,
}: {
  masks: Mask[];
  selected: string | null;
  onSelect: (id: string | null, kind?: Mask["kind"]) => void;
  onChange: (masks: Mask[]) => void;
  commit: () => void;
  brush: BrushState;
  setBrush: (b: BrushState) => void;
  picking: boolean;
  setPicking: (on: boolean) => void;
}) {
  const t = useT();
  const sel = masks.find((x) => x.id === selected) ?? null;
  const patch = (p: Partial<Mask>) => onChange(masks.map((x) => (x.id === selected ? ({ ...x, ...p } as Mask) : x)));
  const NAMES: Record<Mask["kind"], string> = { linear: k("Gradient {n}"), radial: k("Radial {n}"), brush: k("Brush {n}"), range: k("Colour {n}") };
  const add = (kind: Mask["kind"]) => {
    const n = masks.filter((x) => x.kind === kind).length + 1;
    const mk = newMask(kind, t(NAMES[kind], { n }));
    onChange([...masks, mk]);
    onSelect(mk.id, kind);
    if (kind === "range") setPicking(true);
    commit();
    // bring the new mask's sliders into view (the panel can be long)
    requestAnimationFrame(() => {
      const el = document.getElementById("mask-controls");
      if (!el) return;
      // scroll the adjustments column (desktop), not the page
      const col = el.closest("aside");
      // (phones: the page isn't scrolled, so the photo stays in view to draw on)
      if (col && col.scrollHeight > col.clientHeight) col.scrollBy({ top: el.getBoundingClientRect().top - col.getBoundingClientRect().top - 12, behavior: "smooth" });
    });
  };
  const addBtn = (kind: Mask["kind"], label: string) => (
    <button type="button" className="btn ghost sm justify-center" onClick={() => add(kind)} disabled={masks.length >= 12}>
      <Icon name={KIND_ICON[kind]} size={16} />
      {label}
    </button>
  );
  const hint =
    sel?.kind === "brush"
      ? t("Paint on the photo where the mask should act. Erase takes it back.")
      : sel?.kind === "range"
        ? t("Tap a colour on the photo: the mask keeps the colours close to it.")
        : t("Drag the handles on the photo to place it. Switch the brush to Paint or Erase to refine it.");
  return (
    <div>
      <div className="grid grid-cols-2 gap-1.5">
        {addBtn("linear", t("Linear"))}
        {addBtn("radial", t("Radial"))}
        {addBtn("brush", t("Brush"))}
        {addBtn("range", t("Colour"))}
      </div>
      {masks.length === 0 && <p className="mt-2.5 text-[13px] text-ink-3">{t("A mask changes only part of the photo: a sky, a face, an edge. Add one, then drag its handles on the photo.")}</p>}
      <ul className="mt-2 grid gap-1">
        <AnimatePresence initial={false}>
          {masks.map((x) => (
            <m.li key={x.id} layout initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
              <div className={`flex items-center gap-1 rounded-[10px] border px-1.5 ${x.id === selected ? "border-[var(--accent-edge)] bg-tint" : "border-rule"}`}>
                <button type="button" className="flex min-h-10 flex-1 items-center gap-2 px-1 text-left text-[13.5px] font-semibold" aria-pressed={x.id === selected} onClick={() => onSelect(x.id === selected ? null : x.id)}>
                  <Icon name={KIND_ICON[x.kind]} size={16} className="text-ink-3" />
                  <span className={x.on ? "" : "text-ink-3 line-through"}>{x.name}</span>
                  {x.color && <span className="h-3 w-3 rounded-full border border-rule" style={{ background: swatch(x.color.L, x.color.a, x.color.b) }} aria-hidden />}
                </button>
                <button
                  type="button"
                  className="grid h-9 w-9 place-items-center rounded-lg text-ink-3 hover:bg-well hover:text-ink"
                  aria-label={x.on ? t("Turn off {name}", { name: x.name }) : t("Turn on {name}", { name: x.name })}
                  onClick={() => (onChange(masks.map((y) => (y.id === x.id ? { ...y, on: !y.on } : y))), commit())}
                >
                  <Icon name={x.on ? "eye" : "eyeOff"} size={17} />
                </button>
                <button
                  type="button"
                  className="grid h-9 w-9 place-items-center rounded-lg text-ink-3 hover:bg-well hover:text-err"
                  aria-label={t("Delete {name}", { name: x.name })}
                  onClick={() => {
                    onChange(masks.filter((y) => y.id !== x.id));
                    if (selected === x.id) onSelect(null);
                    commit();
                  }}
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </m.li>
          ))}
        </AnimatePresence>
      </ul>
      {sel && (
        <div className="mt-3 scroll-mt-4" id="mask-controls">
          <p className="mb-1 text-[12.5px] text-ink-3">{hint}</p>
          <Tip id="mask-tint" className="mb-2">
            {t("The red tint shows where the mask reaches. Narrow it to bright or dark areas with Brightness range.")}
          </Tip>

          {/* the brush: paint on or erase, for every kind of mask */}
          <p className="mb-1 mt-2 text-[13px] font-semibold text-ink-2">{t("Brush")}</p>
          <Seg
            label={t("Brush")}
            value={brush.mode}
            onChange={(mode) => {
              setBrush({ ...brush, mode });
              if (mode !== "off") setPicking(false);
            }}
            options={[
              ["off", sel.kind === "brush" ? t("Off") : t("Handles")],
              ["add", t("Paint"), "brush"],
              ["erase", t("Erase"), "eraser"],
            ]}
          />
          {brush.mode !== "off" && (
            <>
              <Slider label={t("Size")} value={brush.size} min={1} max={100} neutral={DEFAULT_BRUSH.size} onChange={(v) => setBrush({ ...brush, size: v })} />
              <Slider label={t("Feather")} value={brush.feather} min={0} max={100} neutral={DEFAULT_BRUSH.feather} onChange={(v) => setBrush({ ...brush, feather: v })} />
            </>
          )}
          {sel.strokes.length > 0 && (
            <button type="button" className="mt-1 min-h-9 text-[13px] font-semibold text-link hover:underline" onClick={() => (patch({ strokes: [] }), commit())}>
              {t("Clear the brush strokes ({n})", { n: sel.strokes.length })}
            </button>
          )}

          <p className="mb-0 mt-4 text-[13px] font-semibold text-ink-2">{t("Adjustments")}</p>
          {LOCAL_KEYS.map((key) => (
            <Slider
              key={key}
              label={t(LOCAL_LABEL[key])}
              value={sel.adj[key]}
              min={key === "exposure" ? -4 : -100}
              max={key === "exposure" ? 4 : 100}
              step={key === "exposure" ? 0.05 : 1}
              track={key === "temp" ? TEMP : key === "tint" ? TINT : undefined}
              format={key === "exposure" ? (v) => (v > 0 ? "+" : "") + v.toFixed(2) : undefined}
              onChange={(v) => patch({ adj: { ...sel.adj, [key]: v } })}
              onCommit={commit}
            />
          ))}
          {sel.kind === "radial" && <Slider label={t("Feather")} value={sel.feather} min={0} max={100} neutral={50} onChange={(v) => patch({ feather: v })} onCommit={commit} />}

          {/* colour range */}
          <p className="mb-1 mt-4 text-[13px] font-semibold text-ink-2">{t("Colour range")}</p>
          {sel.color ? (
            <>
              <div className="flex items-center gap-2">
                <span className="h-8 w-8 shrink-0 rounded-lg border border-rule" style={{ background: swatch(sel.color.L, sel.color.a, sel.color.b) }} aria-hidden />
                <button type="button" className="btn ghost sm" aria-pressed={picking} onClick={() => (setPicking(!picking), setBrush({ ...brush, mode: "off" }))}>
                  <Icon name="drop" size={15} />
                  {picking ? t("Tap the photo…") : t("Pick again")}
                </button>
                <button type="button" className="min-h-9 px-1 text-[13px] font-semibold text-link hover:underline" onClick={() => (patch({ color: null }), commit())}>
                  {t("Remove")}
                </button>
              </div>
              <Slider label={t("Tolerance")} value={sel.color.tol} min={0} max={100} neutral={35} onChange={(v) => patch({ color: { ...sel.color!, tol: v } })} onCommit={commit} />
            </>
          ) : (
            <button type="button" className="btn ghost sm" aria-pressed={picking} onClick={() => (setPicking(!picking), setBrush({ ...brush, mode: "off" }))}>
              <Icon name="drop" size={15} />
              {picking ? t("Tap the photo…") : t("Pick a colour")}
            </button>
          )}

          <p className="mb-0 mt-4 text-[13px] font-semibold text-ink-2">{t("Brightness range")}</p>
          <Slider label={t("From")} value={sel.range.lo} min={0} max={100} onChange={(v) => patch({ range: { lo: Math.min(v, sel.range.hi - 5), hi: sel.range.hi } })} onCommit={commit} format={(v) => `${Math.round(v)}`} />
          <Slider label={t("To")} value={sel.range.hi} min={0} max={100} neutral={100} onChange={(v) => patch({ range: { lo: sel.range.lo, hi: Math.max(v, sel.range.lo + 5) } })} onCommit={commit} format={(v) => `${Math.round(v)}`} />
          <label className="mt-2 flex min-h-10 items-center gap-2.5 text-[13.5px]">
            <input type="checkbox" checked={sel.invert} onChange={(e) => (patch({ invert: e.target.checked }), commit())} className="h-4 w-4 accent-[var(--accent-edge)]" />
            {sel.kind === "radial" ? t("Affect the outside instead") : sel.kind === "linear" ? t("Flip the gradient") : t("Invert")}
          </label>
          <button type="button" className="btn ghost sm mt-1 w-full justify-center" onClick={() => onSelect(null)}>
            {t("Done")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Weights drawn as a red tint over the photo: the shape, the strokes and, with a small copy of the
 * photo as it is before the adjustments, the brightness and colour ranges too.
 */
function Tint({ mask, crop, aspect, src }: { mask: Mask; crop: Crop; aspect: number; src: ImageData | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const w = src?.width ?? 120, h = src?.height ?? Math.max(1, Math.round(w / ((aspect * crop.w) / crop.h)));
    c.width = w;
    c.height = h;
    const wt = maskWeights(mask, w, h, crop, aspect);
    if (src) applyRanges(wt, src.data, mask);
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(w, h);
    for (let j = 0; j < wt.length; j++) {
      img.data[j * 4] = 235;
      img.data[j * 4 + 1] = 52;
      img.data[j * 4 + 2] = 70;
      img.data[j * 4 + 3] = Math.round(wt[j] * 120);
    }
    ctx.putImageData(img, 0, 0);
  }, [mask, crop, aspect, src]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />;
}

type Drag = { part: string; start: { u: number; v: number }; mask: Mask } | null;

/**
 * Over the photo, for the selected mask: handles (gradients), the brush (paint or erase, with its
 * outline following the pointer) or the colour picker. The overlay covers exactly the displayed,
 * cropped picture; positions convert to the mask's frame coordinates through the crop.
 */
export function MaskOverlay({
  mask,
  crop,
  width,
  height,
  onChange,
  onCommit,
  brush,
  picking,
  onPick,
  src,
}: {
  mask: Mask;
  crop: Crop;
  width: number;
  height: number;
  onChange: (m: Mask) => void;
  onCommit: () => void;
  brush: BrushState;
  picking: boolean;
  /** a point of the displayed picture, 0..1 */
  onPick: (u: number, v: number) => void;
  src: ImageData | null;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const painting = useRef<{ mask: Mask; last: [number, number] } | null>(null);
  const aspect = frameAspect(width, height, crop);
  // frame → displayed pixels (in the image's own pixel units, which the SVG viewBox uses)
  const X = (fx: number) => ((fx - crop.x) / crop.w) * width;
  const Y = (fy: number) => ((fy - crop.y) / crop.h) * height;
  const fW = width / crop.w, fH = height / crop.h;
  const brushing = brush.mode !== "off" && !picking;
  const r = brushRadius(brush.size);

  const at = (e: React.PointerEvent) => {
    const b = box.current!.getBoundingClientRect();
    const u = (e.clientX - b.left) / b.width, v = (e.clientY - b.top) / b.height;
    return { u: crop.x + u * crop.w, v: crop.y + v * crop.h };
  };
  const down = (part: string) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag({ part, start: at(e), mask });
  };

  // painting: a new stroke on pointer down, points added as the pointer travels a quarter of the brush
  const paintDown = (e: React.PointerEvent) => {
    if (picking) {
      const b = box.current!.getBoundingClientRect();
      onPick((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height);
      return;
    }
    if (!brushing) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = at(e);
    const stroke: Stroke = { mode: brush.mode === "erase" ? "erase" : "add", r, feather: brush.feather, pts: [round(p.u), round(p.v)] };
    const next = { ...mask, strokes: [...mask.strokes, stroke] } as Mask;
    painting.current = { mask: next, last: [p.u, p.v] };
    onChange(next);
  };
  const move = (e: React.PointerEvent) => {
    const b = box.current!.getBoundingClientRect();
    if (brushing) setHover({ x: e.clientX - b.left, y: e.clientY - b.top });
    const pt = painting.current;
    if (pt) {
      const p = at(e);
      const d = Math.hypot((p.u - pt.last[0]) * aspect, p.v - pt.last[1]);
      if (d < r * 0.25) return;
      const strokes = pt.mask.strokes.slice();
      const s = strokes[strokes.length - 1];
      strokes[strokes.length - 1] = { ...s, pts: [...s.pts, round(p.u), round(p.v)] };
      pt.mask = { ...pt.mask, strokes } as Mask;
      pt.last = [p.u, p.v];
      onChange(pt.mask);
      return;
    }
    if (!drag) return;
    const p = at(e), dd = { u: p.u - drag.start.u, v: p.v - drag.start.v }, o = drag.mask;
    if (o.kind === "linear") {
      if (drag.part === "a") onChange({ ...o, x0: p.u, y0: p.v });
      else if (drag.part === "b") onChange({ ...o, x1: p.u, y1: p.v });
      else onChange({ ...o, x0: o.x0 + dd.u, y0: o.y0 + dd.v, x1: o.x1 + dd.u, y1: o.y1 + dd.v });
    } else if (o.kind === "radial") {
      if (drag.part === "c") onChange({ ...o, cx: o.cx + dd.u, cy: o.cy + dd.v });
      else if (drag.part === "rx") onChange({ ...o, rx: Math.max(0.02, Math.abs(p.u - o.cx)) });
      else if (drag.part === "ry") onChange({ ...o, ry: Math.max(0.02, Math.abs(p.v - o.cy)) });
    }
  };
  const up = () => {
    if (drag || painting.current) onCommit();
    painting.current = null;
    setDrag(null);
  };
  const key = (part: string) => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const dir = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!dir) return;
    e.preventDefault();
    const [du, dv] = dir, o = mask;
    if (o.kind === "linear") {
      if (part === "a") onChange({ ...o, x0: o.x0 + du, y0: o.y0 + dv });
      else if (part === "b") onChange({ ...o, x1: o.x1 + du, y1: o.y1 + dv });
      else onChange({ ...o, x0: o.x0 + du, y0: o.y0 + dv, x1: o.x1 + du, y1: o.y1 + dv });
    } else if (o.kind === "radial") {
      if (part === "c") onChange({ ...o, cx: o.cx + du, cy: o.cy + dv });
      else if (part === "rx") onChange({ ...o, rx: Math.max(0.02, o.rx + du) });
      else onChange({ ...o, ry: Math.max(0.02, o.ry + dv) });
    }
    onCommit();
  };

  const handles = useMemo(() => {
    if (brushing || picking) return [];
    if (mask.kind === "linear") {
      const ax = X(mask.x0), ay = Y(mask.y0), bx = X(mask.x1), by = Y(mask.y1);
      return [
        { part: "a", x: ax, y: ay, label: t("Gradient start") },
        { part: "b", x: bx, y: by, label: t("Gradient end") },
        { part: "mid", x: (ax + bx) / 2, y: (ay + by) / 2, label: t("Move the gradient") },
      ];
    }
    if (mask.kind === "radial")
      return [
        { part: "c", x: X(mask.cx), y: Y(mask.cy), label: t("Move the circle") },
        { part: "rx", x: X(mask.cx + mask.rx), y: Y(mask.cy), label: t("Width") },
        { part: "ry", x: X(mask.cx), y: Y(mask.cy - mask.ry), label: t("Height") },
      ];
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mask, crop, width, height, t, brushing, picking]);

  // guide lines for the gradients
  let guides: React.ReactNode = null;
  if (mask.kind === "linear") {
    const ax = X(mask.x0), ay = Y(mask.y0), bx = X(mask.x1), by = Y(mask.y1);
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, far = (width + height) * 2;
    guides = (
      <>
        <line x1={ax - nx * far} y1={ay - ny * far} x2={ax + nx * far} y2={ay + ny * far} className="stroke-white" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        <line x1={bx - nx * far} y1={by - ny * far} x2={bx + nx * far} y2={by + ny * far} className="stroke-white" strokeWidth={1.5} strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />
        <line x1={ax} y1={ay} x2={bx} y2={by} className="stroke-white" strokeWidth={1} vectorEffect="non-scaling-stroke" opacity={0.7} />
      </>
    );
  } else if (mask.kind === "radial") {
    const cx = X(mask.cx), cy = Y(mask.cy), rx = mask.rx * fW, ry = mask.ry * fH, inner = 1 - mask.feather / 100;
    guides = (
      <>
        <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" className="stroke-white" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        {inner > 0.02 && <ellipse cx={cx} cy={cy} rx={rx * inner} ry={ry * inner} fill="none" className="stroke-white" strokeWidth={1} strokeDasharray="5 5" vectorEffect="non-scaling-stroke" opacity={0.8} />}
      </>
    );
  }

  const boxH = box.current?.getBoundingClientRect().height ?? 0;
  const rPx = (r * boxH) / crop.h;
  return (
    <div
      ref={box}
      className={`absolute inset-0 touch-none select-none ${picking ? "cursor-crosshair" : brushing ? "cursor-none" : ""}`}
      onPointerDown={paintDown}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => setHover(null)}
      role={brushing || picking ? "application" : undefined}
      aria-label={picking ? t("Tap the colour to keep") : brushing ? (brush.mode === "erase" ? t("Erase on the photo") : t("Paint on the photo")) : undefined}
    >
      <Tint mask={mask} crop={crop} aspect={aspect} src={src} />
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden [filter:drop-shadow(0_0_1.5px_rgb(0_0_0/.7))]" aria-hidden>
        {guides}
      </svg>
      {brushing && hover && (
        <span
          aria-hidden
          className={`pointer-events-none absolute rounded-full border-2 ${brush.mode === "erase" ? "border-dashed border-white" : "border-white"} shadow-[0_0_0_1px_rgb(0_0_0/.5)]`}
          style={{ left: hover.x - rPx, top: hover.y - rPx, width: rPx * 2, height: rPx * 2 }}
        >
          <span className="absolute inset-0 m-auto block rounded-full border border-white/70" style={{ width: `${(1 - brush.feather / 100) * 100}%`, height: `${(1 - brush.feather / 100) * 100}%` }} />
        </span>
      )}
      {handles.map((h) => (
        <button
          key={h.part}
          type="button"
          aria-label={h.label}
          title={h.label}
          onPointerDown={down(h.part)}
          onKeyDown={key(h.part)}
          className={`absolute grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 cursor-grab place-items-center rounded-full active:cursor-grabbing`}
          style={{ left: `${(h.x / width) * 100}%`, top: `${(h.y / height) * 100}%` }}
        >
          <span className={`block rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/.45),0_1px_4px_rgb(0_0_0/.5)] ${h.part === "c" || h.part === "mid" ? "h-4 w-4 bg-[var(--accent)]" : "h-3.5 w-3.5 bg-black/40"}`} />
        </button>
      ))}
    </div>
  );
}

const round = (v: number) => Math.round(v * 1e5) / 1e5;
