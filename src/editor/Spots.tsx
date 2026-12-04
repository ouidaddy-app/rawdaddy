import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { apply, invert, type Affine } from "../edit/geometry";
import { newSpotId, spotRadius, type Spot, type SpotMode } from "../edit/spots";
import { Icon } from "../components/icons";
import { Tip } from "../components/Tip";
import { useT } from "../i18n";
import { Seg } from "./Masks";
import { Slider } from "./Slider";

/** What the pointer does on the photo for spot removal, and the settings for new spots. */
export interface SpotTool {
  on: boolean;
  mode: SpotMode;
  /** 1..100, see spotRadius */
  size: number;
  feather: number;
  opacity: number;
  /** show a black-and-white edge view that makes dust stand out */
  visualize: boolean;
  /** 1..100 */
  level: number;
}
export const DEFAULT_SPOT_TOOL: SpotTool = { on: false, mode: "heal", size: 18, feather: 40, opacity: 100, visualize: false, level: 50 };

/** Size slider position for a radius (the inverse of spotRadius). */
const sizeOf = (r: number) => Math.round(Math.max(1, Math.min(100, 100 * Math.max(0, (r - 0.0015) / 0.12) ** (1 / 1.7))));

/** The Remove spots panel: the tool, its settings (for the selected spot, or new ones), and the list. */
export function SpotsPanel({
  spots,
  selected,
  onSelect,
  onChange,
  commit,
  tool,
  setTool,
}: {
  spots: Spot[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onChange: (s: Spot[]) => void;
  commit: () => void;
  tool: SpotTool;
  setTool: (t: SpotTool) => void;
}) {
  const t = useT();
  const sel = spots.find((s) => s.id === selected) ?? null;
  // a slider sets the selected spot (if any) and the next ones
  const setValue = (key: "size" | "feather" | "opacity", v: number) => {
    setTool({ ...tool, [key]: v });
    if (sel) onChange(spots.map((s) => (s.id === sel.id ? (key === "size" ? { ...s, r: spotRadius(v) } : { ...s, [key]: v }) : s)));
  };
  const setMode = (mode: SpotMode) => {
    setTool({ ...tool, mode });
    if (sel) {
      onChange(spots.map((s) => (s.id === sel.id ? { ...s, mode } : s)));
      commit();
    }
  };
  return (
    <div className="grid gap-3 pb-3">
      <button
        type="button"
        aria-pressed={tool.on}
        onClick={() => setTool({ ...tool, on: !tool.on })}
        className={`btn w-full justify-center ${tool.on ? "" : "ghost"}`}
      >
        <Icon name="spot" size={17} />
        {tool.on ? t("Removing spots: on") : t("Remove spots")}
      </button>
      <p className="m-0 text-[12.5px] text-ink-3">
        {tool.on
          ? t("Click a spot, or drag over a line or a wire. The dashed circle is where it copies from: drag it somewhere better. Delete removes the selected spot; [ and ] change the size.")
          : t("For dust, sensor spots, wires and small distractions. Each spot copies from a nearby place and blends in.")}
      </p>
      <Seg
        label={t("Spot type")}
        value={sel?.mode ?? tool.mode}
        onChange={setMode}
        options={[
          ["heal", t("Heal"), "heal"],
          ["clone", t("Clone"), "clone"],
        ]}
      />
      <div>
        <Slider label={t("Size")} value={sel ? sizeOf(sel.r) : tool.size} min={1} max={100} neutral={DEFAULT_SPOT_TOOL.size} onChange={(v) => setValue("size", v)} onCommit={commit} />
        <Slider label={t("Feather")} value={sel?.feather ?? tool.feather} min={0} max={100} neutral={DEFAULT_SPOT_TOOL.feather} onChange={(v) => setValue("feather", v)} onCommit={commit} />
        <Slider label={t("Opacity")} value={sel?.opacity ?? tool.opacity} min={0} max={100} neutral={100} onChange={(v) => setValue("opacity", v)} onCommit={commit} />
      </div>
      <label className="flex items-center gap-2 text-[13.5px] font-semibold">
        <input type="checkbox" checked={tool.visualize} onChange={(e) => setTool({ ...tool, visualize: e.target.checked, on: e.target.checked || tool.on })} className="h-4 w-4 accent-[var(--accent)]" />
        {t("Visualize spots")}
      </label>
      {tool.visualize && <Slider label={t("Visibility")} value={tool.level} min={1} max={100} neutral={50} onChange={(v) => setTool({ ...tool, level: v })} />}
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="text-ink-2">{spots.length === 1 ? t("1 spot") : t("{n} spots", { n: spots.length })}</span>
        <span className="flex-1" />
        {sel && (
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => {
              onChange(spots.filter((s) => s.id !== sel.id));
              onSelect(null);
              commit();
            }}
          >
            {t("Delete spot")}
          </button>
        )}
        {spots.length > 0 && (
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => {
              onChange([]);
              onSelect(null);
              commit();
            }}
          >
            {t("Clear all")}
          </button>
        )}
      </div>
      <Tip id="spots-dust">{t("Sensor dust sits in the same place on every photo of a shoot: copy this photo's settings, then paste them onto the others with Spot removal ticked.")}</Tip>
    </div>
  );
}

type Pt = [number, number];
type Drag = { kind: "new"; pts: Pt[] } | { kind: "source" | "target"; id: string; from: Pt; spot: Spot } | null;

/**
 * Spots on the photo. Coordinates: spots live on the upright photo (0..1 of srcW × srcH); `M`
 * maps the upright photo's pixels to the shown picture's pixels (width × height).
 */
export function SpotOverlay({
  spots,
  selected,
  onSelect,
  onChange,
  onCommit,
  tool,
  setTool,
  srcW,
  srcH,
  M,
  width,
  height,
  pickSource,
  visual,
}: {
  spots: Spot[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onChange: (s: Spot[]) => void;
  onCommit: () => void;
  tool: SpotTool;
  setTool: (t: SpotTool) => void;
  srcW: number;
  srcH: number;
  M: Affine;
  width: number;
  height: number;
  /** where a new spot should copy from (normalised offset) */
  pickSource: (pts: number[], r: number) => { dx: number; dy: number };
  /** the shown picture, for the dust view */
  visual: ImageData | null;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [hover, setHover] = useState<Pt | null>(null);
  const Mi = useMemo(() => invert(M), [M]);
  const k = Math.hypot(M[0], M[1]); // upright pixels → shown pixels
  // normalised photo ↔ shown pixels
  const toView = (x: number, y: number): Pt => apply(M, x * srcW, y * srcH) as Pt;
  const fromView = (x: number, y: number): Pt => {
    const [u, v] = apply(Mi, x, y);
    return [u / srcW, v / srcH];
  };
  const radius = (r: number) => r * srcH * k;
  const newR = spotRadius(tool.size);

  // the pointer, in shown pixels
  const at = (e: React.PointerEvent | PointerEvent): Pt => {
    const b = box.current!.getBoundingClientRect();
    return [((e.clientX - b.left) / b.width) * width, ((e.clientY - b.top) / b.height) * height];
  };
  const hit = (p: Pt): { id: string; part: "source" | "target" } | null => {
    // the selected spot first, then the newest
    const order = [...spots].sort((a, b) => (a.id === selected ? -1 : b.id === selected ? 1 : 0) || spots.indexOf(b) - spots.indexOf(a));
    for (const s of order) {
      const R = Math.max(7, radius(s.r));
      for (const part of ["source", "target"] as const) {
        for (let i = 0; i < s.pts.length; i += 2) {
          const [x, y] = toView(s.pts[i] + (part === "source" ? s.dx : 0), s.pts[i + 1] + (part === "source" ? s.dy : 0));
          if (Math.hypot(p[0] - x, p[1] - y) <= R + 3) return { id: s.id, part };
        }
      }
    }
    return null;
  };

  const down = (e: React.PointerEvent) => {
    if (!tool.on || e.button > 0) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = at(e);
    const h = hit(p);
    if (h) {
      const s = spots.find((x) => x.id === h.id)!;
      onSelect(s.id);
      setDrag({ kind: h.part, id: s.id, from: fromView(...p), spot: s });
    } else {
      onSelect(null);
      setDrag({ kind: "new", pts: [p] });
    }
  };
  const move = (e: React.PointerEvent) => {
    const p = at(e);
    setHover(p);
    if (!drag) return;
    if (drag.kind === "new") {
      const last = drag.pts[drag.pts.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= Math.max(2, radius(newR) / 3)) setDrag({ kind: "new", pts: [...drag.pts, p] });
      return;
    }
    const [u, v] = fromView(...p), du = u - drag.from[0], dv = v - drag.from[1];
    const s = drag.spot;
    const next: Spot =
      drag.kind === "source"
        ? { ...s, dx: s.dx + du, dy: s.dy + dv }
        : // the target moves; its source stays where it was
          { ...s, pts: s.pts.map((q, i) => q + (i % 2 ? dv : du)), dx: s.dx - du, dy: s.dy - dv };
    onChange(spots.map((x) => (x.id === s.id ? next : x)));
  };
  const up = () => {
    if (!drag) return;
    if (drag.kind === "new") {
      // a short wobble is a dab, a longer drag a stroke
      const first = drag.pts[0];
      const stroke = drag.pts.some((q) => Math.hypot(q[0] - first[0], q[1] - first[1]) > Math.max(3, radius(newR) * 0.5));
      const pts = (stroke ? drag.pts : [first]).flatMap((q) => fromView(...q)).map((v) => Math.round(v * 1e5) / 1e5);
      const { dx, dy } = pickSource(pts, newR);
      const s: Spot = { id: newSpotId(), mode: tool.mode, pts, r: newR, feather: tool.feather, opacity: tool.opacity, dx, dy };
      onChange([...spots, s]);
      onSelect(s.id);
    }
    setDrag(null);
    onCommit();
  };

  // keys: Delete removes the selected spot, [ and ] change the size, Escape stops the tool
  useEffect(() => {
    if (!tool.on) return;
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if ((e.key === "Delete" || e.key === "Backspace") && selected) {
        e.preventDefault();
        onChange(spots.filter((s) => s.id !== selected));
        onSelect(null);
        onCommit();
      } else if (e.key === "[" || e.key === "]") {
        const size = Math.max(1, Math.min(100, tool.size + (e.key === "]" ? 4 : -4)));
        setTool({ ...tool, size });
        if (selected) {
          onChange(spots.map((s) => (s.id === selected ? { ...s, r: spotRadius(size) } : s)));
          onCommit();
        }
      } else if (e.key === "Escape") setTool({ ...tool, on: false });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const path = (pts: number[], ox = 0, oy = 0) => {
    const v: Pt[] = [];
    for (let i = 0; i < pts.length; i += 2) v.push(toView(pts[i] + ox, pts[i + 1] + oy));
    return v.length === 1 ? null : "M" + v.map((q) => q.join(" ")).join("L");
  };
  const mark = (s: Spot) => {
    const R = radius(s.r), isSel = s.id === selected;
    const [tx, ty] = toView(s.pts[0], s.pts[1]), [sx, sy] = toView(s.pts[0] + s.dx, s.pts[1] + s.dy);
    const tp = path(s.pts), sp = path(s.pts, s.dx, s.dy);
    const shape = (cx: number, cy: number, p: string | null, dashed: boolean) =>
      p ? (
        <path d={p} fill="none" stroke="white" strokeOpacity={isSel ? 0.55 : 0.35} strokeWidth={R * 2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={dashed ? `${R * 0.6} ${R * 0.6}` : undefined} />
      ) : (
        <circle cx={cx} cy={cy} r={R} fill="none" stroke="white" strokeWidth={isSel ? 2 : 1.25} strokeDasharray={dashed ? "4 3" : undefined} vectorEffect="non-scaling-stroke" />
      );
    return (
      <g key={s.id} opacity={isSel || !selected ? 1 : 0.7}>
        {isSel && <line x1={sx} y1={sy} x2={tx} y2={ty} stroke="white" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        {(isSel || !tp) && shape(sx, sy, sp, true)}
        {shape(tx, ty, tp, false)}
        {isSel && <circle cx={tx} cy={ty} r={2.5} fill="var(--accent)" stroke="white" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
      </g>
    );
  };
  const boxH = box.current?.getBoundingClientRect().height ?? height;
  const css = boxH / height; // shown pixels → CSS pixels
  const cursorR = radius(newR) * css;

  return (
    <div
      ref={box}
      className={`absolute inset-0 touch-none select-none ${tool.on ? "cursor-none" : "pointer-events-none"}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => setHover(null)}
      role={tool.on ? "application" : undefined}
      aria-label={tool.on ? t("Click a spot to remove it") : undefined}
    >
      {tool.visualize && visual && <DustView img={visual} level={tool.level} />}
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden [filter:drop-shadow(0_0_1.5px_rgb(0_0_0/.75))]" aria-hidden>
        {tool.on && spots.map(mark)}
        {drag?.kind === "new" && drag.pts.length > 1 && (
          <path d={"M" + drag.pts.map((q) => q.join(" ")).join("L")} fill="none" stroke="white" strokeOpacity={0.45} strokeWidth={radius(newR) * 2} strokeLinecap="round" strokeLinejoin="round" />
        )}
      </svg>
      <AnimatePresence>
        {tool.on && hover && !drag && (
          <m.span
            aria-hidden
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ type: "spring", stiffness: 500, damping: 32 }}
            className="pointer-events-none absolute rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/.5)]"
            style={{ left: hover[0] * css - cursorR, top: hover[1] * css - cursorR, width: cursorR * 2, height: cursorR * 2 }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * The dust view: brightness minus its own blur, so smooth areas go black and every speck, edge and
 * spot of dust shows up white (as Lightroom's Visualize Spots). Level sets how faint a speck shows.
 */
function DustView({ img, level }: { img: ImageData; level: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const diff = useMemo(() => {
    const { width: w, height: h, data } = img;
    const g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
    // a box blur of radius 4, twice (close to a Gaussian), across then down
    const blur = (a: Float32Array) => {
      const r = 4, o = new Float32Array(w * h), q = new Float32Array(w * h);
      for (let y = 0; y < h; y++) {
        let s = 0;
        for (let x = -r; x <= r; x++) s += a[y * w + Math.min(w - 1, Math.max(0, x))];
        for (let x = 0; x < w; x++) {
          o[y * w + x] = s / (2 * r + 1);
          s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)];
        }
      }
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let y = -r; y <= r; y++) s += o[Math.min(h - 1, Math.max(0, y)) * w + x];
        for (let y = 0; y < h; y++) {
          q[y * w + x] = s / (2 * r + 1);
          s += o[Math.min(h - 1, y + r + 1) * w + x] - o[Math.max(0, y - r) * w + x];
        }
      }
      return q;
    };
    const b = blur(blur(g));
    for (let i = 0; i < w * h; i++) g[i] = Math.abs(g[i] - b[i]);
    return g;
  }, [img]);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d")!;
    const out = ctx.createImageData(img.width, img.height);
    const gain = 1.5 + (level / 100) ** 2 * 30;
    for (let i = 0; i < diff.length; i++) {
      const v = Math.min(255, diff[i] * gain);
      out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = v;
      out.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
  }, [diff, level, img.width, img.height]);
  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}
