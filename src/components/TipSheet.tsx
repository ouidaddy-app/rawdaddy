import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { APP_NAME, DONATE_URL } from "../config";
import { SITE_URL } from "../seo";
import { useT } from "../i18n";
import { Icon } from "./icons";
import { Modal } from "./Modal";
import { onTip, tipsOn } from "../lib/tip";

/** Rising steam over the cup, drawn as three short strokes that drift up and fade, on a loop. */
function Cup({ thanks }: { thanks: boolean }) {
  return (
    <div className="relative mx-auto grid size-[84px] place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)] shadow-[0_10px_30px_-12px_var(--accent-edge)]">
      <AnimatePresence mode="popLayout" initial={false}>
        {thanks ? (
          <m.span key="heart" initial={{ scale: 0, rotate: -20 }} animate={{ scale: [0, 1.25, 1], rotate: 0 }} transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}>
            <Icon name="heart" size={40} />
          </m.span>
        ) : (
          <m.span key="cup" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 22 }}>
            <Icon name="coffee" size={40} />
          </m.span>
        )}
      </AnimatePresence>
      {!thanks &&
        [0, 1, 2].map((i) => (
          <m.span
            key={i}
            aria-hidden="true"
            className="absolute top-1 h-3 w-[3px] rounded-full bg-[var(--accent-ink)]/40"
            style={{ left: 33 + i * 8 }}
            animate={{ y: [6, -10], opacity: [0, 0.9, 0] }}
            transition={{ duration: 1.8, repeat: Infinity, delay: i * 0.45, ease: "easeOut" }}
          />
        ))}
      {thanks &&
        [...Array(8)].map((_, i) => (
          <m.span
            key={`p${i}`}
            aria-hidden="true"
            className="absolute size-2 rounded-full bg-[var(--accent)]"
            initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            animate={{ x: Math.cos((i / 8) * 2 * Math.PI) * 62, y: Math.sin((i / 8) * 2 * Math.PI) * 62, opacity: 0, scale: 0.4 }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          />
        ))}
    </div>
  );
}

/**
 * The tip sheet: why tipping helps, a Ko-fi button, a free alternative (share the app), and a
 * thank-you when you come back from Ko-fi. Mounted once in the layout; opened with openTip().
 */
export function TipSheet() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [thanks, setThanks] = useState(false);
  const [copied, setCopied] = useState(false);
  const went = useRef(false);

  useEffect(() => onTip(() => { setThanks(false); setCopied(false); setOpen(true); }), []);
  // back from Ko-fi's tab: say thanks (we can't know whether a tip was left, so the words don't assume)
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === "visible" && went.current) {
        went.current = false;
        setThanks(true);
      }
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);

  if (!tipsOn()) return null;
  const share = async () => {
    const data = { title: APP_NAME, text: t("Free photo tools that run on your device."), url: SITE_URL };
    try {
      if (navigator.share) await navigator.share(data);
      else {
        await navigator.clipboard.writeText(SITE_URL);
        setCopied(true);
      }
    } catch {
      /* closed the share sheet */
    }
  };
  const perks: [Parameters<typeof Icon>[0]["name"], string][] = [
    ["cloud", t("Hosting and bandwidth, so it stays fast and free")],
    ["sparkle", t("New tools and newer cameras")],
    ["film", t("More Daddy Recipes")],
  ];

  return (
    <Modal open={open} onClose={() => setOpen(false)} title={thanks ? t("Thank you") : t("Tip {app}", { app: APP_NAME })}>
      <div className="space-y-5 pb-1 text-center">
        <Cup thanks={thanks} />
        <AnimatePresence mode="wait" initial={false}>
          {thanks ? (
            <m.div key="thanks" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="space-y-4">
              <p className="mx-auto max-w-[36ch] text-[15px] leading-relaxed text-ink-2">
                {t("If you left a tip, thank you. It goes straight into keeping {app} free, with no ads and no account.", { app: APP_NAME })}
              </p>
              <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>
                {t("Back to my photos")}
              </button>
            </m.div>
          ) : (
            <m.div key="ask" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="space-y-5">
              <p className="mx-auto max-w-[40ch] text-[15px] leading-relaxed text-ink-2">
                {t("{app} has no ads, no account and no subscription, and your photos never leave your device. Tips are what keep it that way.", { app: APP_NAME })}
              </p>
              <ul className="mx-auto max-w-[340px] space-y-2 text-left">
                {perks.map(([icon, text], i) => (
                  <m.li
                    key={text}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.1 + i * 0.06, type: "spring", stiffness: 380, damping: 30 }}
                    className="flex items-center gap-3 rounded-[12px] border border-rule bg-well px-3 py-2.5 text-[14px] text-ink"
                  >
                    <Icon name={icon} size={18} className="shrink-0 text-ink-2" />
                    {text}
                  </m.li>
                ))}
              </ul>
              <div className="space-y-2.5">
                <m.a
                  href={DONATE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn w-full max-w-[340px]"
                  onClick={() => (went.current = true)}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                >
                  <Icon name="coffee" size={20} />
                  {t("Tip on Ko-fi")}
                </m.a>
                <p className="text-[12.5px] text-ink-3">{t("One-off, any amount, no Ko-fi account needed. Opens ko-fi.com.")}</p>
              </div>
              <div className="border-t border-rule pt-4">
                <p className="mb-2 text-[13.5px] text-ink-3">{t("No budget? Sharing it helps just as much.")}</p>
                <button type="button" className="btn ghost sm" onClick={share}>
                  <Icon name="share" size={17} />
                  {copied ? t("Link copied") : t("Share {app}", { app: APP_NAME })}
                </button>
              </div>
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </Modal>
  );
}

/** The "Tip" button in the top bar. */
export function TipButton({ onClick }: { onClick: () => void }) {
  const t = useT();
  if (!tipsOn()) return null;
  return (
    <m.button
      type="button"
      onClick={onClick}
      className="topnav-link group text-ink"
      aria-label={t("Tip {app}", { app: APP_NAME })}
      whileTap={{ scale: 0.92 }}
    >
      <m.span className="inline-flex text-[var(--link)]" animate={{ scale: [1, 1.18, 1, 1.12, 1] }} transition={{ duration: 1.2, repeat: Infinity, repeatDelay: 6, ease: "easeInOut" }}>
        <Icon name="heart" size={18} />
      </m.span>
      <span className="hidden sm:inline">{t("Tip")}</span>
    </m.button>
  );
}
