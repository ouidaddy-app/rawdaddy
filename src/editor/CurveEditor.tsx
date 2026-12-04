import { useMemo, useRef, useState } from "react";
import { monotoneCurve } from "../edit/color";
import type { Point } from "../edit/model";
import { useT } from "../i18n";

const S = 256;

/** A point curve: tap to add a point, drag to move, double-tap a point to remove it. */
export function CurveEditor({ points, onChange, onCommit, color = "var(--text)" }: { points: Point[]; onChange: (p: Point[]) => void; onCommit: () => void; color?: string }) {
  const t = useT();
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const path = useMemo(() => {
    const f = monotoneCurve(points.map(([x, y]) => [x, y]));
    let d = "";
    for (let x = 0; x <= 255; x += 3) d += `${x ? "L" : "M"}${x},${255 - Math.min(255, Math.max(0, f(x)))}`;
    return d + `L255,${255 - points[points.length - 1][1]}`;
  }, [points]);

  const at = (e: React.PointerEvent): Point => {
    const r = svg.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * 255), Math.round(255 - ((e.clientY - r.top) / r.height) * 255)].map((v) => Math.min(255, Math.max(0, v))) as Point;
  };
  const move = (i: number, [x, y]: Point) => {
    const p = points.map((q) => [...q] as Point);
    const lo = i === 0 ? 0 : p[i - 1][0] + 2, hi = i === p.length - 1 ? 255 : p[i + 1][0] - 2;
    p[i] = [i === 0 ? 0 : i === p.length - 1 ? 255 : Math.min(hi, Math.max(lo, x)), y];
    onChange(p);
  };

  return (
    <div>
      <svg
        ref={svg}
        viewBox={`0 0 ${S - 1} ${S - 1}`}
        className="aspect-square w-full touch-none select-none rounded-lg border border-rule bg-well"
        role="img"
        aria-label={t("Tone curve")}
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget && (e.target as Element).tagName !== "path" && (e.target as Element).tagName !== "line") return;
          const p = at(e);
          const next = [...points, p].sort((a, b) => a[0] - b[0]).filter((q, i, a) => i === 0 || q[0] > a[i - 1][0]);
          onChange(next);
          setDrag(next.findIndex((q) => q[0] === p[0]));
          svg.current!.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => drag !== null && move(drag, at(e))}
        onPointerUp={() => {
          if (drag !== null) onCommit();
          setDrag(null);
        }}
      >
        {[64, 128, 192].map((v) => (
          <g key={v} stroke="var(--line)" strokeWidth="1">
            <line x1={v} y1="0" x2={v} y2="255" />
            <line x1="0" y1={v} x2="255" y2={v} />
          </g>
        ))}
        <line x1="0" y1="255" x2="255" y2="0" stroke="var(--line-strong)" strokeDasharray="3 4" />
        <path d={path} fill="none" stroke={color} strokeWidth="2.2" />
        {points.map(([x, y], i) => (
          <circle
            key={i}
            cx={x}
            cy={255 - y}
            r={drag === i ? 7 : 5.5}
            fill="var(--surface)"
            stroke={color}
            strokeWidth="2"
            style={{ cursor: "grab" }}
            onPointerDown={(e) => {
              e.stopPropagation();
              setDrag(i);
              svg.current!.setPointerCapture(e.pointerId);
            }}
            onDoubleClick={() => {
              if (i === 0 || i === points.length - 1) return;
              onChange(points.filter((_, j) => j !== i));
              onCommit();
            }}
          />
        ))}
      </svg>
      <p className="mt-1 text-[12px] text-ink-3">{t("Tap the line to add a point; drag to move it; double-tap a point to remove it.")}</p>
    </div>
  );
}
