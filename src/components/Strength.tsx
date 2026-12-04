import { useT } from "../i18n";
import { pct } from "../lib/exportLut";

/** How strongly the LUT applies. Affects the preview and the downloaded file. */
export function Strength({ value, onChange, id }: { value: number; onChange: (v: number) => void; id: string }) {
  const t = useT();
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className="shrink-0 text-[13.5px] font-semibold text-ink-2">
        {t("Strength")}
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={1}
        value={pct(value)}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="h-6 w-full min-w-0 max-w-64 accent-[var(--link)]"
      />
      <output htmlFor={id} className="num w-11 shrink-0 text-right text-[13.5px] font-semibold">
        {pct(value)}%
      </output>
    </div>
  );
}
