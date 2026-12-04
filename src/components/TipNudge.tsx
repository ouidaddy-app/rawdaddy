import { m } from "motion/react";
import { APP_NAME } from "../config";
import { useT } from "../i18n";
import { Icon } from "./icons";
import { neverAsk, openTip, savedSoFar } from "../lib/tip";

/** A one-line, occasional thank-you after saving (lib/tip.ts decides when), leading to the tip sheet. */
export function TipNudge({ onDone }: { onDone: () => void }) {
  const t = useT();
  const n = savedSoFar();
  return (
    <m.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 6 }}
      transition={{ type: "spring", stiffness: 380, damping: 30 }}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border border-[var(--accent-edge)] bg-[var(--accent-tint)] px-3.5 py-3 text-[13.5px] text-ink"
    >
      <Icon name="heart" size={18} className="shrink-0 text-[var(--link)]" />
      <span className="min-w-0 flex-1 basis-[200px]">
        {t("{n} photos saved with {app}. If it's earning its keep, a tip keeps it free.", { n, app: APP_NAME })}
      </span>
      <span className="flex items-center gap-1.5">
        <button type="button" className="btn sm min-h-[34px] px-3.5" onClick={() => { openTip(); onDone(); }}>
          {t("Tip")}
        </button>
        <button type="button" className="rounded-[8px] px-2 py-1.5 text-[12.5px] font-semibold opacity-75 hover:opacity-100" onClick={() => { neverAsk(); onDone(); }}>
          {t("Don't ask again")}
        </button>
      </span>
    </m.div>
  );
}
