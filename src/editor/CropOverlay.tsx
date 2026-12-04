import { useEffect, useRef, useState } from "react";
import type { Crop } from "../edit/model";
import { useT } from "../i18n";

type Handle = "move" | "nw" | "ne" | "sw" | "se";

/**
 * The crop rectangle over the whole straightened frame. Drag inside to move, corners to resize.
 * `ratio` is width ÷ height in frame pixels (null for free); frameW/frameH give the frame's shape.
 */
export function CropOverlay({ frame, crop, ratio, onChange, onCommit }: { frame: ImageData; crop: Crop; ratio: number | null; onChange: (c: Crop) => void; onCommit: () => void }) {
  const t = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ h: Handle; x: number; y: number; c: Crop } | null>(null);
  useEffect(() => {
    const c = canvas.current!;
    c.width = frame.width;
    c.height = frame.height;
    c.getContext("2d")!.putImageData(frame, 0, 0);
  }, [frame]);

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const r = box.current!.getBoundingClientRect();
    const dx = (e.clientX - drag.x) / r.width, dy = (e.clientY - drag.y) / r.height;
    const c = { ...drag.c };
    if (drag.h === "move") {
      c.x = Math.min(1 - c.w, Math.max(0, c.x + dx));
      c.y = Math.min(1 - c.h, Math.max(0, c.y + dy));
    } else {
      const west = drag.h.includes("w"), north = drag.h.includes("n");
      let x0 = c.x, y0 = c.y, x1 = c.x + c.w, y1 = c.y + c.h;
      if (west) x0 = Math.min(x1 - 0.05, Math.max(0, x0 + dx));
      else x1 = Math.max(x0 + 0.05, Math.min(1, x1 + dx));
      if (north) y0 = Math.min(y1 - 0.05, Math.max(0, y0 + dy));
      else y1 = Math.max(y0 + 0.05, Math.min(1, y1 + dy));
      let w = x1 - x0, h = y1 - y0;
      if (ratio) {
        // keep the ratio (in normalised units it's ratio × frameH ÷ frameW), anchored at the opposite corner
        const r2 = (ratio * frame.height) / frame.width;
        if (w / h > r2) w = h * r2;
        else h = w / r2;
        const maxW = west ? c.x + c.w : 1 - c.x, maxH = north ? c.y + c.h : 1 - c.y;
        if (w > maxW) (w = maxW), (h = w / r2);
        if (h > maxH) (h = maxH), (w = h * r2);
        x0 = west ? c.x + c.w - w : c.x;
        y0 = north ? c.y + c.h - h : c.y;
      }
      Object.assign(c, { x: x0, y: y0, w, h });
    }
    onChange(c);
  };
  const start = (h: Handle) => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag({ h, x: e.clientX, y: e.clientY, c: crop });
  };
  const pct = (v: number) => `${v * 100}%`;
  const handle = "absolute h-5 w-5 border-[3px] border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]";

  return (
    <div
      ref={box}
      className="relative inline-block max-h-full max-w-full touch-none select-none"
      onPointerMove={onMove}
      onPointerUp={() => {
        if (drag) onCommit();
        setDrag(null);
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.05 : 0.01;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (!d) return;
        e.preventDefault();
        onChange({ ...crop, x: Math.min(1 - crop.w, Math.max(0, crop.x + d[0])), y: Math.min(1 - crop.h, Math.max(0, crop.y + d[1])) });
        onCommit();
      }}
      tabIndex={0}
      role="group"
      aria-label={t("Crop area. Drag to move, drag a corner to resize, or use the arrow keys.")}
    >
      <canvas ref={canvas} className="block max-h-[inherit] max-w-full" style={{ maxHeight: "inherit" }} />
      {/* shade outside the crop */}
      <div className="pointer-events-none absolute inset-0" style={{ background: "rgba(0,0,0,0.5)", clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 0,${pct(crop.x)} ${pct(crop.y)},${pct(crop.x)} ${pct(crop.y + crop.h)},${pct(crop.x + crop.w)} ${pct(crop.y + crop.h)},${pct(crop.x + crop.w)} ${pct(crop.y)},${pct(crop.x)} ${pct(crop.y)})` }} />
      <div
        className="absolute cursor-move border border-white/90"
        style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h) }}
        onPointerDown={start("move")}
      >
        {/* thirds */}
        <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="border-[0.5px] border-white/30" />
          ))}
        </div>
        <span className={`${handle} -left-1 -top-1 cursor-nwse-resize border-b-0 border-r-0`} onPointerDown={start("nw")} />
        <span className={`${handle} -right-1 -top-1 cursor-nesw-resize border-b-0 border-l-0`} onPointerDown={start("ne")} />
        <span className={`${handle} -bottom-1 -left-1 cursor-nesw-resize border-r-0 border-t-0`} onPointerDown={start("sw")} />
        <span className={`${handle} -bottom-1 -right-1 cursor-nwse-resize border-l-0 border-t-0`} onPointerDown={start("se")} />
      </div>
    </div>
  );
}
