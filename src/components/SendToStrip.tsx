import { m } from "motion/react";
import { useEffect, useRef } from "react";
import { Icon } from "./icons";
import { StripLogo } from "./StripLogo";
import { useLocale, useT } from "../i18n";
import { handOff, stripLink, STRIP_TOOLS, type StripTool } from "../lib/handoff";

/**
 * Shown once photos are saved: open them in a StripDaddy tool (blur, resize, compress), already loaded. The link opens
 * StripDaddy in a new tab (a real link, so no pop-up blocker gets in the way) and, in the same tap,
 * RAWDaddy keeps the photos for StripDaddy to collect (lib/handoff.ts).
 */
export function SendToStrip({ files, onClose }: { files: File[]; onClose?: () => void }) {
  const t = useT();
  const locale = useLocale();
  const n = files.length;
  const box = useRef<HTMLElement>(null);
  // it appears under the save button, often below the fold on a phone: bring it into view
  useEffect(() => {
    const id = setTimeout(() => box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 250);
    return () => clearTimeout(id);
  }, []);
  const label: Record<StripTool, string> = { redact: t("Blur faces & plates"), resize: t("Resize & crop"), compress: t("Compress") };
  return (
    <m.section
      ref={box}
      aria-label={t("Send to StripDaddy")}
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.98 }}
      transition={{ type: "spring", stiffness: 380, damping: 30 }}
      className="relative rounded-[14px] border border-rule bg-well p-3.5"
    >
      {onClose && (
        <button type="button" onClick={onClose} aria-label={t("Close")} className="absolute right-2 top-2 grid size-8 place-items-center rounded-full text-ink-3 hover:bg-panel hover:text-ink">
          <Icon name="close" size={16} />
        </button>
      )}
      <div className="flex items-start gap-3 pr-8">
        <m.span initial={{ rotate: -14, scale: 0.6 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: "spring", stiffness: 420, damping: 18, delay: 0.05 }} className="shrink-0">
          <StripLogo size={38} />
        </m.span>
        <div className="min-w-0">
          <p className="m-0 text-[14.5px] font-bold text-ink">{t("Before you post")}</p>
          <p className="m-0 mt-0.5 text-[13px] text-ink-3">
            {n === 1 ? t("Open this photo in StripDaddy, ready to go. It stays on this device.") : t("Open these {n} photos in StripDaddy, ready to go. They stay on this device.", { n })}
          </p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {STRIP_TOOLS.map((tool, i) => (
          <m.a
            key={tool}
            href={stripLink(tool, locale)}
            target="_blank"
            rel="noopener"
            onClick={() => void handOff(files)}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08 + i * 0.04, type: "spring", stiffness: 400, damping: 30 }}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            className="flex flex-col items-center gap-1.5 rounded-[10px] border border-rule bg-panel px-2 py-2.5 text-center text-[13px] font-semibold text-ink no-underline hover:border-ink-3 sm:flex-row sm:px-2.5 sm:py-2 sm:text-left sm:text-[13.5px]"
          >
            <Icon name={tool} size={17} className="shrink-0 text-ink-2" />
            <span className="min-w-0 leading-tight">{label[tool]}</span>
          </m.a>
        ))}
      </div>
    </m.section>
  );
}
