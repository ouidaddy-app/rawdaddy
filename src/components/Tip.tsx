import { useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { useT } from "../i18n";
import { Icon } from "./icons";

const KEY = "rd.tips";
function seen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
  } catch {
    return new Set();
  }
}

/**
 * A one-time tip: shown until dismissed, then never again in this browser. Short, placed where the
 * thing it explains is, and never blocking the work.
 */
export function Tip({ id, children, className = "", show = true }: { id: string; children: React.ReactNode; className?: string; show?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(() => !seen().has(id));
  const close = () => {
    setOpen(false);
    try {
      const s = seen();
      s.add(id);
      localStorage.setItem(KEY, JSON.stringify([...s]));
    } catch {
      /* private mode: it shows again next time, which is fine */
    }
  };
  return (
    <AnimatePresence>
      {open && show && (
        <m.div
          role="note"
          initial={{ opacity: 0, y: -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, scale: 0.98 }}
          transition={{ type: "spring", stiffness: 420, damping: 32 }}
          className={`flex items-start gap-2.5 rounded-xl border border-[var(--accent-edge)] bg-tint px-3 py-2.5 text-[13.5px] leading-snug text-ink ${className}`}
        >
          <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[12px] font-bold text-black" aria-hidden>
            i
          </span>
          <div className="min-w-0 flex-1">{children}</div>
          <button type="button" onClick={close} className="-my-1 -mr-1 inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-[12.5px] font-semibold text-ink-2 hover:bg-well hover:text-ink">
            <Icon name="check" size={14} />
            {t("Got it")}
          </button>
        </m.div>
      )}
    </AnimatePresence>
  );
}
