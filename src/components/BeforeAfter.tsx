import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";

interface Props {
  before: ImageData;
  after: ImageData;
  pixelated?: boolean;
  label?: string;
  className?: string;
  initial?: number;
}

function Paint({ img, pixelated, style }: { img: ImageData; pixelated?: boolean; style?: React.CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = img.width;
    c.height = img.height;
    c.getContext("2d")?.putImageData(img, 0, 0);
  }, [img]);
  return (
    <canvas
      ref={ref}
      aria-hidden
      className={`absolute inset-0 h-full w-full ${pixelated ? "pixelated" : ""}`}
      style={style}
    />
  );
}

/** Original on the left, LUT on the right; drag, tap or use arrow keys to move the split. */
export function BeforeAfter({ before, after, pixelated, label, className = "", initial = 50 }: Props) {
  const t = useT();
  const [pos, setPos] = useState(initial);
  return (
    <div
      className={`relative select-none overflow-hidden bg-well ${className}`}
      style={{ aspectRatio: `${before.width} / ${before.height}` }}
    >
      <Paint img={before} pixelated={pixelated} />
      <Paint img={after} pixelated={pixelated} style={{ clipPath: `inset(0 0 0 ${pos}%)` }} />
      <div className="pointer-events-none absolute inset-y-0 w-px bg-white/90 mix-blend-difference" style={{ left: `${pos}%` }} />
      <div
        className="pointer-events-none absolute top-1/2 h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-black/35 backdrop-blur-sm"
        style={{ left: `${pos}%` }}
      >
        <svg viewBox="0 0 24 24" className="h-full w-full p-1.5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 6l-5 6 5 6M15 6l5 6-5 6" />
        </svg>
      </div>
      <span className="pointer-events-none absolute bottom-2 left-2 rounded-sm bg-black/50 px-1.5 py-0.5 text-[11px] font-semibold text-white">{t("Original")}</span>
      <span className="pointer-events-none absolute bottom-2 right-2 rounded-sm bg-black/50 px-1.5 py-0.5 text-[11px] font-semibold text-white">LUT</span>
      <input
        type="range"
        min={0}
        max={100}
        step={0.5}
        value={pos}
        aria-label={label ?? t("Compare original and LUT")}
        onChange={(e) => setPos(Number(e.target.value))}
        className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
      />
    </div>
  );
}
