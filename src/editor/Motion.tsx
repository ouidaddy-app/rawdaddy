import { useRef, useState } from "react";
import { m as motionEl } from "motion/react";
import { NO_MOTION, type Crop, type Motion, type MotionKind } from "../edit/model";
import type { Mask } from "../edit/masks";
import { Tip } from "../components/Tip";
import { useT } from "../i18n";
import { Seg } from "./Masks";
import { Slider } from "./Slider";

/** The Motion blur panel: kind, amount, direction or centre, trail, and where it applies. */
export function MotionPanel({ value, masks, set, commit, onAddSubject }: { value: Motion; masks: Mask[]; set: (m: Motion) => void; commit: () => void; onAddSubject: () => void }) {
  const t = useT();
  const v = value;
  const put = (p: Partial<Motion>, now = false) => {
    set({ ...v, ...p });
    if (now) commit();
  };
  const where = v.mask ? `${v.mask}|${v.outside ? "out" : "in"}` : "";
  const missing = v.mask && !masks.some((x) => x.id === v.mask);
  return (
    <div className="grid gap-3 pb-3">
      <p className="m-0 text-[12.5px] text-ink-3">{t("Movement after the fact: streaks along a direction, a zoom burst or a spin. Keep the subject sharp by brushing it in Masks and choosing Outside it below.")}</p>
      <Seg
        label={t("Kind of blur")}
        value={v.kind}
        onChange={(kind: MotionKind) => put({ kind }, true)}
        options={[
          ["pan", t("Pan"), "motion"],
          ["zoom", t("Zoom"), "burst"],
          ["spin", t("Spin"), "rotate"],
        ]}
      />
      <div>
        <Slider label={t("Amount")} value={v.amount} min={0} max={100} neutral={0} onChange={(x) => put({ amount: x })} onCommit={commit} />
        {v.kind === "pan" ? (
          <>
            <Slider label={t("Direction")} value={v.angle} min={-180} max={180} neutral={0} onChange={(x) => put({ angle: x })} onCommit={commit} format={(x) => `${Math.round(x)}°`} />
            <Slider label={t("Trail")} value={v.trail} min={0} max={100} neutral={0} onChange={(x) => put({ trail: x })} onCommit={commit} />
          </>
        ) : (
          <p className="mt-1 flex items-center justify-between gap-2 text-[12.5px] text-ink-3">
            {t("Drag the cross on the photo to move the centre.")}
            {(v.x !== 0.5 || v.y !== 0.5) && (
              <button type="button" className="font-semibold text-link hover:underline" onClick={() => put({ x: 0.5, y: 0.5 }, true)}>
                {t("Centre it")}
              </button>
            )}
          </p>
        )}
      </div>
      <label className="grid gap-1 text-[13.5px] font-semibold">
        {t("Where")}
        <select
          className="w-full rounded-[10px] border border-rule bg-well px-2.5 py-2 text-[14px] font-normal"
          value={missing ? "" : where}
          onChange={(e) => {
            const [id, side] = e.target.value.split("|");
            put({ mask: id ?? "", outside: side !== "in" }, true);
          }}
        >
          <option value="">{t("Whole photo")}</option>
          {masks.map((mk) => (
            <optgroup key={mk.id} label={mk.name}>
              <option value={`${mk.id}|out`}>{t("Outside {name}", { name: mk.name })}</option>
              <option value={`${mk.id}|in`}>{t("Inside {name}", { name: mk.name })}</option>
            </optgroup>
          ))}
        </select>
      </label>
      {missing && <p className="m-0 text-[12.5px] font-semibold text-warn">{t("Its mask was deleted: the blur is off until you choose where it goes.")}</p>}
      {!masks.length && (
        <button type="button" className="btn ghost sm justify-self-start" onClick={onAddSubject}>
          {t("Brush a subject to keep sharp")}
        </button>
      )}
      {v.amount > 0 && (
        <button type="button" className="btn ghost sm justify-self-start" onClick={() => put({ ...NO_MOTION }, true)}>
          {t("Remove the blur")}
        </button>
      )}
      <Tip id="motion-pan">{t("A panning shot: brush the moving subject in Masks, choose Outside it here, set Direction to where it's heading and add some Trail.")}</Tip>
    </div>
  );
}

/**
 * On the photo: the pan direction (an arrow to turn) or the zoom and spin centre (a cross to
 * drag). Coordinates: the motion's centre is in the frame before the crop; the view shows the crop.
 */
export function MotionOverlay({ value, crop, onChange, onCommit }: { value: Motion; crop: Crop; onChange: (m: Motion) => void; onCommit: () => void }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const v = value;
  // the centre in the view (0..1)
  const vx = (v.x - crop.x) / crop.w, vy = (v.y - crop.y) / crop.h;
  const rel = (e: React.PointerEvent) => {
    const b = box.current!.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height, b.width, b.height] as const;
  };
  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    const [x, y, W, H] = rel(e);
    if (v.kind === "pan") {
      // the arrow points from the middle of the view to the pointer
      const a = (Math.atan2(-(y - 0.5) * H, (x - 0.5) * W) * 180) / Math.PI;
      onChange({ ...v, angle: Math.round(a) });
    } else onChange({ ...v, x: Math.round((crop.x + x * crop.w) * 1000) / 1000, y: Math.round((crop.y + y * crop.h) * 1000) / 1000 });
  };
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag(true);
  };
  const up = () => {
    if (!drag) return;
    setDrag(false);
    onCommit();
  };
  return (
    <div ref={box} className="pointer-events-none absolute inset-0 select-none" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {v.kind === "pan" ? (
        <motionEl.button
          type="button"
          aria-label={t("Direction: drag to turn")}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              onChange({ ...v, angle: ((v.angle + (e.key === "ArrowLeft" ? 5 : -5) + 540) % 360) - 180 });
            }
          }}
          onKeyUp={onCommit}
          className="pointer-events-auto absolute left-1/2 top-1/2 grid h-24 w-24 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full active:cursor-grabbing"
          animate={{ rotate: -v.angle }}
          transition={{ type: "spring", stiffness: 420, damping: 30 }}
        >
          <svg viewBox="0 0 96 96" className="h-full w-full [filter:drop-shadow(0_0_1.5px_rgb(0_0_0/.8))]" aria-hidden>
            <circle cx="48" cy="48" r="5" fill="white" />
            <path d="M14 48h56 M60 36l14 12l-14 12" stroke="white" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M14 38h22 M14 58h22" stroke="white" strokeOpacity=".6" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </motionEl.button>
      ) : (
        <button
          type="button"
          aria-label={t("Blur centre: drag to move")}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          className="pointer-events-auto absolute grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none place-items-center"
          style={{ left: `${vx * 100}%`, top: `${vy * 100}%` }}
        >
          <svg viewBox="0 0 44 44" className="h-full w-full [filter:drop-shadow(0_0_1.5px_rgb(0_0_0/.8))]" aria-hidden>
            <circle cx="22" cy="22" r="9" stroke="white" strokeWidth="2" fill="none" />
            <path d="M22 4v10 M22 30v10 M4 22h10 M30 22h10" stroke="white" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      )}
      {drag && v.kind === "pan" && (
        <span className="absolute left-1/2 top-[calc(50%+56px)] -translate-x-1/2 rounded-full bg-black/60 px-2 py-0.5 text-[12px] font-semibold text-white">{Math.round(v.angle)}°</span>
      )}
    </div>
  );
}
