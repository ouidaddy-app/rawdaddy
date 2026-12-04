import { useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { today, zipLuts } from "../lib/exportLut";
import { LutActions } from "../components/LutActions";
import { PageHead } from "../components/PageHead";
import { dateFmt, useLocale, useMsg, useT } from "../i18n";
import { Link } from "../i18n/link";
import {
  deleteLut, download, exportBackup, importBackup, renameLut, useLuts, type SavedLut,
} from "../lib/store";

export default function Projects() {
  const t = useT();
  const luts = useLuts();
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [zipping, setZipping] = useState(false);
  const restore = useRef<HTMLInputElement>(null);

  return (
    <div>
      <PageHead
        icon="library"
        title={t("My LUTs")}
        blurb={t("Saved in this browser on this device. Clearing site data removes them, so keep a backup.")}
        actions={
          <>
            <button
              type="button"
              disabled={!luts?.length || zipping}
              onClick={async () => {
                if (!luts) return;
                setZipping(true);
                try {
                  download(await zipLuts(luts.map((l) => ({ cube: l.cube, name: l.name, strength: 1 }))), `RAWDaddy LUTs ${today()}.zip`);
                } finally {
                  setZipping(false);
                }
              }}
              className="btn sm"
            >
              {zipping ? t("Making…") : t("Download all (.zip)")}
            </button>
            <button
              type="button"
              disabled={!luts?.length}
              onClick={async () => download(await exportBackup(), `rawdaddy-backup-${today()}.json`)}
              className="btn ghost sm"
            >
              {t("Download backup")}
            </button>
            <button type="button" onClick={() => restore.current?.click()} className="btn ghost sm">
              {t("Restore backup")}
            </button>
            <input
              ref={restore}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  const n = await importBackup(f);
                  setMsg({
                    text: n === 0 ? t("Everything in that backup is already here.") : n === 1 ? t("Restored 1 LUT.") : t("Restored {n} LUTs.", { n }),
                  });
                } catch (err) {
                  setMsg({ text: err instanceof Error ? err.message : t("Couldn't read that backup."), bad: true });
                }
              }}
            />
          </>
        }
      />
      {msg && <Status msg={msg} />}

      {luts === null ? (
        <p className="mt-10 text-ink-3">{t("Loading…")}</p>
      ) : luts.length === 0 ? (
        <div className="plate mt-2 px-6 py-14 text-center">
          <p className="text-[17px] font-bold">{t("No LUTs yet")}</p>
          <p className="mt-1 text-[14.5px] text-ink-2">{t("LUTs you make in LUT Studio are saved here.")}</p>
          <Link to="lut" className="btn mt-5">
            {t("Open LUT Studio")}
          </Link>
        </div>
      ) : (
        <>
          <p className="mt-6 text-[13.5px] text-ink-3">
            {t("Click a name to rename it. Open a LUT for its downloads, preview and Fujifilm recipe.")}
          </p>
          <ul className="mt-3 divide-y divide-rule border-y border-rule">
            <AnimatePresence initial={false}>
              {luts.map((l) => (
                <Row key={l.id} l={l} />
              ))}
            </AnimatePresence>
          </ul>
        </>
      )}
    </div>
  );
}

function Status({ msg }: { msg: { text: string; bad?: boolean } }) {
  const tr = useMsg();
  return (
    <p role="status" className={`mt-4 text-[14px] ${msg.bad ? "text-err" : "text-ok"}`}>
      {tr(msg.text)}
    </p>
  );
}

function Row({ l }: { l: SavedLut }) {
  const t = useT();
  const locale = useLocale();
  const [name, setName] = useState(l.name);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [strength, setStrength] = useState(1);
  const tr = useMsg();

  const commit = () => {
    const n = name.trim() || l.name;
    setName(n);
    if (n !== l.name) renameLut(l.id, n);
  };

  return (
    <m.li
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0, transition: { duration: 0.2 } }}
      className="overflow-hidden py-4"
    >
      <div className="flex items-start gap-4">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? t("Close {name}", { name }) : t("Open {name}", { name })}
          className="shrink-0 rounded-[10px]"
        >
          <img src={l.thumb} alt="" className="h-16 w-16 rounded-[10px] bg-well object-cover" />
        </button>
        <div className="min-w-0 flex-1">
          <label className="sr-only" htmlFor={`r-${l.id}`}>{t("LUT name")}</label>
          <input
            id={`r-${l.id}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            title={t("Rename")}
            className="w-full rounded-[10px] border border-transparent bg-transparent px-1 py-0.5 text-[16.5px] font-bold hover:border-rule focus:border-rule focus:bg-well focus:outline-none"
          />
          <p className="num px-1 text-[13px] text-ink-3">
            {dateFmt(locale).format(l.createdAt)} · {t("{n}-point", { n: l.size })}
            {l.warnings.length > 0 && (
              <span className="text-warn">
                {" "}· {l.warnings.length === 1 ? t("1 warning") : t("{n} warnings", { n: l.warnings.length })}
              </span>
            )}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[14px]">
            <button type="button" className="min-h-9 font-semibold text-link hover:underline" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {open ? t("Close") : t("Open")}
            </button>
            {confirm ? (
              <span className="flex gap-3">
                <button type="button" className="min-h-9 font-semibold text-err hover:underline" onClick={() => deleteLut(l.id)}>
                  {t("Delete for good")}
                </button>
                <button type="button" className="min-h-9 text-ink-3 hover:underline" onClick={() => setConfirm(false)}>
                  {t("Keep it")}
                </button>
              </span>
            ) : (
              <button type="button" className="min-h-9 text-ink-3 hover:text-err hover:underline" onClick={() => setConfirm(true)}>
                {t("Delete")}
              </button>
            )}
          </div>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <m.div
            key="open"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 36 }}
            className="max-w-2xl overflow-hidden sm:pl-20"
          >
            {l.warnings.length > 0 && (
              <ul className="mt-3 space-y-1 text-[13.5px] text-ink-2">
                {l.warnings.map((w) => <li key={w}>{tr(w)}</li>)}
              </ul>
            )}
            <LutActions id={l.id} source={{ cube: l.cube, name, strength }} onStrength={setStrength} savedId={l.id} />
          </m.div>
        )}
      </AnimatePresence>
    </m.li>
  );
}
