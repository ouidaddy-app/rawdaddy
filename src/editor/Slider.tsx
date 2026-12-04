import { useId, type CSSProperties } from "react";
import { useT } from "../i18n";

/**
 * One adjustment: label, value, range. Double-click (or double-tap) the label to reset.
 * onCommit fires when a drag or key press ends, so a whole drag is one undo step.
 */
export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  neutral = 0,
  onChange,
  onCommit,
  format,
  track,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  neutral?: number;
  onChange: (v: number) => void;
  onCommit?: () => void;
  format?: (v: number) => string;
  /** a CSS background for the track (temperature, tint, hue) */
  track?: string;
}) {
  const t = useT();
  const id = useId();
  const shown = format ? format(value) : (value > 0 && min < 0 ? "+" : "") + (step < 1 ? value.toFixed(2) : Math.round(value));
  const changed = Math.abs(value - neutral) > 1e-9;
  const reset = () => {
    onChange(neutral);
    onCommit?.();
  };
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-0.5 py-1">
      <label htmlFor={id} onDoubleClick={reset} className={`select-none text-[13.5px] ${changed ? "font-semibold text-ink" : "text-ink-2"}`} title={t("Double-click to reset")}>
        {label}
      </label>
      <button
        type="button"
        onClick={reset}
        disabled={!changed}
        className="num min-w-12 rounded-md px-1 text-right text-[13px] tabular-nums text-ink-2 enabled:hover:bg-well enabled:hover:text-ink disabled:cursor-default"
        aria-label={t("Reset {name}", { name: label })}
        title={changed ? t("Reset") : undefined}
      >
        {shown}
      </button>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        onTouchEnd={onCommit}
        className={`rd-range col-span-2 ${track ? "tracked" : ""}`}
        style={track ? ({ "--track": track } as CSSProperties) : undefined}
      />
    </div>
  );
}

/** A collapsible group of adjustments. */
export function Section({ title, open, onToggle, children, badge }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode; badge?: boolean }) {
  return (
    <section className="border-b border-rule">
      <h3 className="m-0">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-2 px-1 py-3 text-left text-[14.5px] font-bold hover:text-ink">
          <span className={`inline-block text-ink-3 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden>
            ›
          </span>
          <span className="flex-1">{title}</span>
          {badge && <span className="h-1.5 w-1.5 rounded-full bg-[var(--link)]" aria-hidden />}
        </button>
      </h3>
      {open && <div className="px-1 pb-3">{children}</div>}
    </section>
  );
}
