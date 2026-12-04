import { useEffect, useRef, useState } from "react";
import { outputSize, sourceBox } from "../edit/geometry";
import type { EditParams } from "../edit/model";
import type { Mask } from "../edit/masks";
import { healCanvas, spotReach, type Spot } from "../edit/spots";
import type { ExtLut } from "../edit/render.worker";
import { denoiseLin, makeCanvas, renderWindow } from "../edit/renderClient";
import { hasNr, nrKey } from "../raw/denoise";
import type { RawDev } from "../raw/dev";
import type { Box, RawInfo } from "../raw/raw";
import { rawBase, toneKey, type RawTone } from "../raw/tone";
import { useT } from "../i18n";

export interface LoupeRaw {
  blob: Blob;
  dev: RawDev;
  info: RawInfo;
  /** the baseline exposure of the preview development, so the loupe matches it */
  scale: number;
}

const MAX_WINDOW = 2400;

/**
 * 100 % for RAW files: only the visible window is developed at full resolution, so a 40 MP file
 * works on a phone (Safari can't hold the whole picture). Drag to pan; the area under the window
 * develops when you let go, with the preview scaled up underneath meanwhile.
 */
export function Loupe({
  raw,
  tone,
  params,
  preview,
  ext,
  masks,
  spots,
  centre,
  onCentre,
  onError,
}: {
  raw: LoupeRaw;
  tone: RawTone;
  /** the colour parameters (lutParamsForRaw of the edit) */
  params: EditParams;
  preview: ImageData | null;
  ext: ExtLut | null;
  masks: Mask[];
  spots?: Spot[];
  centre: [number, number];
  onCentre: (c: [number, number]) => void;
  onError: (msg: string) => void;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const sharp = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<{ w: number; h: number; dpr: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const [shown, setShown] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [busy, setBusy] = useState(false);
  // the developed area, kept while only the tone or colour changes
  const area = useRef<{ key: string; lin: Uint16Array; box: Box; clean?: { key: string; lin: Uint16Array } } | null>(null);

  const fw = raw.info.width, fh = raw.info.height;
  const { width: OW, height: OH } = outputSize(fw, fh, params);

  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight, dpr: Math.min(3, window.devicePixelRatio || 1) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // the window, in full-resolution output pixels
  const win = view
    ? (() => {
        const w = Math.min(OW, MAX_WINDOW, Math.round(view.w * view.dpr)), h = Math.min(OH, MAX_WINDOW, Math.round(view.h * view.dpr));
        const x = Math.round(Math.min(OW - w, Math.max(0, centre[0] * OW - w / 2)));
        const y = Math.round(Math.min(OH - h, Math.max(0, centre[1] * OH - h / 2)));
        return { x, y, w, h };
      })()
    : null;

  // the preview, scaled up underneath
  useEffect(() => {
    if (!preview || !under.current) return;
    const c = under.current;
    c.width = preview.width;
    c.height = preview.height;
    c.getContext("2d")!.putImageData(preview, 0, 0);
    // the canvas exists only once the view is measured
  }, [preview, !!view]); // eslint-disable-line react-hooks/exhaustive-deps

  // develop (when the area moves) and render (when anything changes), after a short pause
  const geoKey = JSON.stringify([params.rotate, params.flipH, params.straighten, params.crop, params.aspect]);
  const winKey = win ? `${win.x},${win.y},${win.w},${win.h}` : "";
  const tKey = toneKey(tone);
  useEffect(() => {
    if (!win || drag) return;
    let live = true;
    const id = window.setTimeout(async () => {
      setBusy(true);
      try {
        // noise reduction looks at neighbours: develop a wider margin so the window's edges match
        const nrOn = hasNr(tone);
        // spots touching the window read their sources from outside it: develop those too
        const need = spotReach(spots, fw, fh, sourceBox(fw, fh, params, OW, OH, win, nrOn ? 64 : 12));
        const key = `${raw.dev.wb}|${raw.dev.highlights}|${need.x},${need.y},${need.w},${need.h}|${nrOn}`;
        if (!area.current || area.current.key !== key) {
          const { developRegion } = await import("../raw/raw");
          const r = await developRegion(raw.blob, raw.dev, raw.info, need);
          if (!live) return;
          area.current = { key, lin: r.lin, box: r.box };
        }
        const a = area.current;
        let lin = a.lin;
        if (nrOn) {
          const nk = nrKey(tone);
          if (a.clean?.key !== nk) {
            const clean = await denoiseLin(a.lin, a.box.w, a.box.h, tone, raw.scale);
            if (!live) return;
            a.clean = { key: nk, lin: clean };
          }
          lin = a.clean!.lin;
        }
        const { c, ctx } = makeCanvas(a.box.w, a.box.h);
        const img = ctx.createImageData(a.box.w, a.box.h);
        rawBase(lin, a.box.w, a.box.h, tone, raw.scale, img.data);
        ctx.putImageData(img, 0, 0);
        healCanvas(ctx as CanvasRenderingContext2D, spots, fw, fh, a.box.x, a.box.y);
        const out = await renderWindow(c, a.box, fw, fh, params, win, ext, masks);
        if (!live || !sharp.current) return;
        sharp.current.width = out.width;
        sharp.current.height = out.height;
        sharp.current.getContext("2d")!.putImageData(out, 0, 0);
        setShown(win);
      } catch (e) {
        if (live) onError(e instanceof Error ? e.message : String(e));
      } finally {
        if (live) setBusy(false);
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winKey, geoKey, tKey, params, ext, masks, drag, raw.dev.wb, raw.dev.highlights, JSON.stringify(spots ?? [])]);

  if (!view || !win) return <div ref={box} className="absolute inset-0" />;
  const css = (px: number) => px / view.dpr;
  const dx = drag?.dx ?? 0, dy = drag?.dy ?? 0;
  // the window's top-left on screen, then everything is placed from it
  const left = (view.w - css(win.w)) / 2 + dx, top = (view.h - css(win.h)) / 2 + dy;

  return (
    <div
      ref={box}
      className="absolute inset-0 cursor-grab touch-none overflow-hidden active:cursor-grabbing"
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setDrag({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, dx: e.clientX - drag.x, dy: e.clientY - drag.y })}
      onPointerUp={() => {
        if (!drag) return;
        const nx = (win.x + win.w / 2 - drag.dx * view.dpr) / OW, ny = (win.y + win.h / 2 - drag.dy * view.dpr) / OH;
        setDrag(null);
        onCentre([Math.min(1, Math.max(0, nx)), Math.min(1, Math.max(0, ny))]);
      }}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => {
        const step = 0.06;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (!d) return;
        e.preventDefault();
        onCentre([Math.min(1, Math.max(0, centre[0] + d[0])), Math.min(1, Math.max(0, centre[1] + d[1]))]);
      }}
      tabIndex={0}
      role="img"
      aria-label={t("Full-resolution view. Drag or use the arrow keys to move around.")}
    >
      {/* the preview, at 100 % scale, placed so the window's area lines up */}
      <canvas
        ref={under}
        aria-hidden
        className="pointer-events-none absolute max-w-none blur-[1.5px]"
        style={{ left: left - css(win.x), top: top - css(win.y), width: css(OW), height: css(OH) }}
      />
      <canvas
        ref={sharp}
        aria-hidden
        className={`pointer-events-none absolute max-w-none ${shown ? "" : "hidden"}`}
        style={shown ? { left: left + css(shown.x - win.x), top: top + css(shown.y - win.y), width: css(shown.w), height: css(shown.h) } : undefined}
      />
      {busy && (
        <p className="absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1 text-[12.5px] font-semibold text-white" role="status">
          {t("Developing this area at full resolution…")}
        </p>
      )}
    </div>
  );
}
