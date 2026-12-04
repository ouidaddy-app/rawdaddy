import { useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { backupLibrary, clearLibrary, deleteProject, nearlyFull, renameProject, requestPersist, restoreLibrary, useProjects, usePresets, useRecipes, useStorage } from "../lib/library";
import { today } from "../lib/exportLut";
import { download, useLuts } from "../lib/store";
import { Icon } from "../components/icons";
import { PageHead } from "../components/PageHead";
import { dateFmt, useLocale, useMsg, useT } from "../i18n";
import { Link, useGo } from "../i18n/link";
import { Modal } from "../components/Modal";
import { Tip } from "../components/Tip";
import { SendToStrip } from "../components/SendToStrip";
import { TipNudge } from "../components/TipNudge";
import { countSaves } from "../lib/tip";
import { exportMany, lookMany, pasteMany, readClip, sidecarsMany, type ExportOptions } from "../lib/batch";
import { BUILTINS } from "../edit/builtins";
import { recipeToLook, STARTERS } from "../fuji/recipe";
import type { Look } from "../edit/model";
import { RAW_EXT } from "../raw/raw";

const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(0.1, b / 1e6).toFixed(1)} MB`);

export default function Library() {
  const t = useT();
  const msg = useMsg();
  const go = useGo();
  const locale = useLocale();
  const projects = useProjects();
  const presets = usePresets();
  const recipes = useRecipes();
  const luts = useLuts();
  const [storage, refresh] = useStorage();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const restore = useRef<HTMLInputElement>(null);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [batch, setBatch] = useState<"paste" | "look" | "export" | "delete" | null>(null);
  const [job, setJob] = useState<{ label: string; done: number; of: number } | null>(null);
  const [batchNote, setBatchNote] = useState<{ text: string; bad?: boolean } | null>(null);
  // photos just exported, offered to StripDaddy
  const [sent, setSent] = useState<File[] | null>(null);
  const [nudge, setNudge] = useState(false);
  const toggle = (id: string) =>
    setSel((x) => {
      const n = new Set(x);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const ids = (projects ?? []).filter((p) => sel.has(p.id)).map((p) => p.id);
  const run = async (label: string, work: (step: (n: number) => void) => Promise<string[]>) => {
    setBatch(null);
    setBatchNote(null);
    setSent(null);
    setNudge(false);
    setJob({ label, done: 0, of: ids.length });
    try {
      const failed = await work((n) => setJob({ label, done: n, of: ids.length }));
      setBatchNote(failed.length ? { text: t("Done, except: {list}.", { list: failed.join(", ") }), bad: true } : { text: t("Done: {n} photos.", { n: ids.length }) });
    } catch (e) {
      setBatchNote({ text: msg(e instanceof Error ? e.message : String(e)), bad: true });
    } finally {
      setJob(null);
    }
  };

  // Lightroom sidecars for the selected RAW photos
  const rawIds = (projects ?? []).filter((p) => sel.has(p.id) && RAW_EXT.test(p.fileName ?? "")).map((p) => p.id);
  const sidecars = async () => {
    const label = t("Writing Lightroom sidecars");
    setBatchNote(null);
    setJob({ label, done: 0, of: rawIds.length });
    try {
      const { zip, failed } = await sidecarsMany(rawIds, (n) => setJob({ label, done: n, of: rawIds.length }));
      if (zip) download(zip, `RAWDaddy sidecars ${today()}.zip`);
      const skipped = ids.length - rawIds.length;
      setBatchNote(
        failed.length
          ? { text: t("Done, except: {list}.", { list: failed.join(", ") }), bad: true }
          : { text: t("{n} sidecars. Unzip them next to the RAW files, then in Lightroom Classic use Metadata › Read Metadata from File.", { n: rawIds.length }) + (skipped ? " " + t("{n} photos aren't RAW files and have no sidecar.", { n: skipped }) : "") },
      );
    } catch (e) {
      setBatchNote({ text: msg(e instanceof Error ? e.message : String(e)), bad: true });
    } finally {
      setJob(null);
    }
  };

  const backup = async (photos: boolean) => {
    setBusy(photos ? "full" : "light");
    setNote(null);
    try {
      download(await backupLibrary(photos), `RAWDaddy library ${today()}${photos ? "" : " (no photos)"}.zip`);
      setNote({ text: t("Backup downloaded. Keep it somewhere other than this browser.") });
    } catch (e) {
      setNote({ text: msg(e instanceof Error ? e.message : String(e)), bad: true });
    } finally {
      setBusy(null);
    }
  };

  const counts = [
    { label: t("Photos"), n: projects?.length, to: "editor" as const },
    { label: t("Presets"), n: presets?.length, to: "presets" as const },
    { label: t("Recipes"), n: recipes?.length, to: "fuji" as const },
    { label: t("LUTs"), n: luts?.length, to: "projects" as const },
  ];
  const pct = storage?.usage && storage.quota ? Math.min(100, (storage.usage / storage.quota) * 100) : 0;

  return (
    <div>
      <PageHead icon="library" title={t("My Library")} blurb={t("Your photos, presets, recipes and LUTs, kept in this browser on this device.")} />

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {counts.map((c) => (
          <li key={c.label}>
            <Link to={c.to} className="tool-card flex-col gap-0.5">
              <span className="num text-[28px] font-bold leading-none">{c.n ?? "–"}</span>
              <span className="text-[14px] text-ink-2">{c.label}</span>
            </Link>
          </li>
        ))}
      </ul>

      {/* photos */}
      <section className="mt-6" aria-labelledby="photos">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="photos" className="wide text-xl">
            {t("Photos")}
          </h2>
          <div className="flex flex-wrap gap-2">
            {!!projects?.length && (
              <button
                type="button"
                className="btn ghost sm"
                aria-pressed={selecting}
                onClick={() => {
                  setSelecting(!selecting);
                  setSel(new Set());
                }}
              >
                <Icon name={selecting ? "close" : "check"} size={16} />
                {selecting ? t("Cancel") : t("Select")}
              </button>
            )}
            <button type="button" className="btn ghost sm" onClick={() => go("editor")}>
              <Icon name="plus" size={16} />
              {t("Add photos")}
            </button>
          </div>
        </div>
        <Tip id="batch" show={!selecting && (projects?.length ?? 0) > 1} className="mt-3">
          {t("Tap Select to paste one photo's settings on others, apply a look to many, or export them together.")}
        </Tip>
        {selecting && (
          <p className="mt-2 flex flex-wrap items-center gap-3 text-[13.5px] text-ink-2">
            {t("Pick the photos to edit or export together.")}
            <button type="button" className="font-semibold text-link hover:underline" onClick={() => setSel(new Set((projects ?? []).map((p) => p.id)))}>
              {t("Select all")}
            </button>
          </p>
        )}
        <AnimatePresence>
          {batchNote && (
            <m.p key={batchNote.text} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="status" className={`mt-2 text-[14px] font-semibold ${batchNote.bad ? "text-err" : "text-ok"}`}>
              {batchNote.text}
            </m.p>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {sent && (
            <div key="strip" className="mt-3 max-w-[460px]">
              <SendToStrip files={sent} onClose={() => setSent(null)} />
            </div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {nudge && (
            <div key="tip" className="mt-2 max-w-[460px]">
              <TipNudge onDone={() => setNudge(false)} />
            </div>
          )}
        </AnimatePresence>
        {projects && projects.length === 0 && <p className="mt-3 text-[14.5px] text-ink-2">{t("No photos yet. Photos you open in the editor are kept here.")}</p>}
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <AnimatePresence initial={false}>
            {projects?.map((p) => (
              <m.li key={p.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }} className="card overflow-hidden p-0">
                <button
                  type="button"
                  onClick={() => (selecting ? toggle(p.id) : go("editor", `?p=${p.id}`))}
                  aria-pressed={selecting ? sel.has(p.id) : undefined}
                  className={`relative block aspect-[4/3] w-full overflow-hidden bg-well ${selecting && sel.has(p.id) ? "ring-[3px] ring-inset ring-[var(--accent-edge)]" : ""}`}
                  aria-label={selecting ? t("Select {name}", { name: p.name }) : t("Open {name}", { name: p.name })}
                >
                  <img src={p.thumb} alt="" className={`h-full w-full object-cover transition-transform ${selecting && sel.has(p.id) ? "scale-[0.94]" : ""}`} />
                  {selecting && (
                    <span className={`absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-full border-2 border-white shadow ${sel.has(p.id) ? "bg-[var(--accent)] text-black" : "bg-black/30"}`} aria-hidden>
                      {sel.has(p.id) && <Icon name="check" size={14} />}
                    </span>
                  )}
                  {/\.(raf|dng|nef|nrw|cr2|cr3|arw|orf|rw2|pef|srw|3fr|iiq|x3f)$/i.test(p.fileName ?? "") && <span className="absolute bottom-2 right-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-white">RAW</span>}
                </button>
                <div className="p-2.5">
                  <input
                    defaultValue={p.name}
                    onBlur={(e) => e.target.value.trim() && e.target.value !== p.name && renameProject(p.id, e.target.value.trim())}
                    aria-label={t("Project name")}
                    className="w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-[14px] font-bold hover:border-rule focus:border-rule focus:bg-well focus:outline-none"
                  />
                  <div className="flex items-center justify-between px-1">
                    <span className="num text-[12.5px] text-ink-3">{dateFmt(locale).format(p.updatedAt)}</span>
                    {confirmId === p.id ? (
                      <button type="button" className="min-h-8 text-[12.5px] font-semibold text-err hover:underline" onClick={() => deleteProject(p.id)}>
                        {t("Delete for good")}
                      </button>
                    ) : (
                      <button type="button" className="grid h-8 w-8 place-items-center rounded-lg text-ink-3 hover:bg-well hover:text-err" onClick={() => setConfirmId(p.id)} aria-label={t("Delete {name}", { name: p.name })}>
                        <Icon name="trash" size={16} />
                      </button>
                    )}
                  </div>
                </div>
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
      </section>

      <AnimatePresence>
        {selecting && (sel.size > 0 || job) && (
          <m.div
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="card sticky bottom-24 z-20 mt-4 flex flex-wrap items-center gap-2 p-2.5 shadow-[var(--shadow-lg)] lg:bottom-4"
            role="toolbar"
            aria-label={t("Batch actions")}
          >
            {job ? (
              <p className="m-0 flex-1 px-2 text-[14px] font-semibold" role="status">
                {t("{label}: {done} of {of}…", { label: job.label, done: job.done, of: job.of })}
              </p>
            ) : (
              <>
                <span className="px-2 text-[14px] font-semibold">{t("{n} selected", { n: sel.size })}</span>
                <span className="flex-1" />
                {readClip() && (
                  <button type="button" className="btn ghost sm" onClick={() => setBatch("paste")}>
                    <Icon name="paste" size={16} />
                    {t("Paste settings")}
                  </button>
                )}
                <button type="button" className="btn ghost sm" onClick={() => setBatch("look")}>
                  <Icon name="presets" size={16} />
                  {t("Apply a look")}
                </button>
                {rawIds.length > 0 && (
                  <button type="button" className="btn ghost sm" onClick={sidecars} title={t("Lightroom sidecars (.xmp) for the RAW files, in a .zip")}>
                    <Icon name="copy" size={16} />
                    {t("Lightroom sidecars")}
                  </button>
                )}
                <button type="button" className="btn sm" onClick={() => setBatch("export")}>
                  <Icon name="download" size={16} />
                  {t("Export")}
                </button>
                <button type="button" className="btn ghost sm text-err" onClick={() => setBatch("delete")} aria-label={t("Delete")}>
                  <Icon name="trash" size={16} />
                </button>
              </>
            )}
          </m.div>
        )}
      </AnimatePresence>

      <PasteDialog
        open={batch === "paste"}
        n={ids.length}
        onClose={() => setBatch(null)}
        onPaste={(o) => {
          const c = readClip();
          if (c) run(t("Pasting settings"), (step) => pasteMany(ids, c, o, step));
        }}
      />
      <LookDialog open={batch === "look"} n={ids.length} onClose={() => setBatch(null)} onPick={(look) => run(t("Applying {name}", { name: look.name }), (step) => lookMany(ids, look, step))} />
      <ExportManyDialog
        open={batch === "export"}
        n={ids.length}
        onClose={() => setBatch(null)}
        onExport={(o) =>
          run(t("Exporting"), async (step) => {
            const { zip, files, failed } = await exportMany(ids, o, step);
            download(zip, `RAWDaddy export ${today()}.zip`);
            setSent(files.length ? files : null);
            if (files.length && countSaves(files.length)) setNudge(true);
            return failed;
          })
        }
      />
      <Modal
        open={batch === "delete"}
        onClose={() => setBatch(null)}
        title={t("Delete {n} photos?", { n: ids.length })}
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setBatch(null)}>
              {t("Cancel")}
            </button>
            <button
              type="button"
              className="btn bg-err text-white"
              onClick={async () => {
                for (const id of ids) await deleteProject(id);
                setSel(new Set());
                setBatch(null);
              }}
            >
              {t("Delete for good")}
            </button>
          </>
        }
      >
        <p className="text-[14.5px]">{t("The photos and their edits leave this device. Exported files you've saved elsewhere aren't touched.")}</p>
      </Modal>

      {/* storage */}
      <section className="card mt-10 p-5" aria-labelledby="storage">
        <h2 id="storage" className="m-0 text-[17px] font-bold">
          {t("Storage on this device")}
        </h2>
        {storage?.usage != null && storage.quota ? (
          <>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-well" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={t("Storage used")}>
              <m.div className={`h-full rounded-full ${pct > 80 ? "bg-err" : "bg-action"}`} initial={{ width: 0 }} animate={{ width: `${Math.max(1, pct)}%` }} transition={{ type: "spring", stiffness: 120, damping: 22 }} />
            </div>
            <p className="mt-2 text-[14px] text-ink-2">{t("{used} used of about {quota} this browser allows.", { used: mb(storage.usage), quota: mb(storage.quota) })}</p>
          </>
        ) : (
          <p className="mt-2 text-[14px] text-ink-3">{t("This browser doesn't say how much space is used.")}</p>
        )}
        {storage && nearlyFull(storage) && <p className="mt-2 rounded-xl bg-warn-bg px-3 py-2 text-[14px] font-semibold text-warn">{t("Storage is nearly full. Download a backup, then delete photos you've finished with.")}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {storage?.persisted ? (
            <p className="m-0 flex items-center gap-2 text-[14px] font-semibold text-ok">
              <Icon name="shield" size={18} />
              {t("Protected: the browser won't clear it to free up space.")}
            </p>
          ) : (
            <>
              <button
                type="button"
                className="btn sm"
                onClick={async () => {
                  const ok = await requestPersist();
                  refresh();
                  setNote(ok ? { text: t("Done: the browser will keep your library when space runs low.") } : { text: t("The browser said no. Installing RAWDaddy as an app usually lets it keep your library."), bad: true });
                }}
              >
                {t("Keep my library safe")}
              </button>
              <span className="text-[13px] text-ink-3">{t("Asks the browser not to clear it when space runs low.")}</span>
            </>
          )}
        </div>
        <p className="mt-3 text-[13px] text-ink-3">
          {t("Even protected, this data goes if you clear the site's data or uninstall the browser. A backup is the only copy that's truly yours.")}
        </p>
      </section>

      {/* backup */}
      <section className="card mt-4 p-5" aria-labelledby="backup">
        <h2 id="backup" className="m-0 text-[17px] font-bold">
          {t("Backup and restore")}
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn sm" disabled={!!busy} onClick={() => backup(true)}>
            <Icon name="download" size={16} />
            {busy === "full" ? t("Making…") : t("Back up everything (.zip)")}
          </button>
          <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => backup(false)}>
            {busy === "light" ? t("Making…") : t("Back up without photos")}
          </button>
          <button type="button" className="btn ghost sm" onClick={() => restore.current?.click()}>
            <Icon name="upload" size={16} />
            {t("Restore a backup")}
          </button>
          <input
            ref={restore}
            type="file"
            accept=".zip,.json,application/zip,application/json"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                const r = await restoreLibrary(f);
                const parts = [
                  t("{n} photos", { n: r.projects }),
                  t("{n} presets", { n: r.presets }),
                  t("{n} recipes", { n: r.recipes }),
                  t("{n} LUTs", { n: r.luts }),
                ];
                setNote({ text: t("Restored: {list}.", { list: parts.join(", ") }) + (r.missingPhotos ? " " + t("{n} photo projects were skipped: the backup has no photos.", { n: r.missingPhotos }) : "") });
              } catch (err) {
                setNote({ text: msg(err instanceof Error ? err.message : String(err)), bad: true });
              }
            }}
          />
        </div>
        <p className="mt-2 text-[13px] text-ink-3">{t("The full backup holds your original photos, every edit with its history, presets, recipes and LUTs. Restoring adds to what's here; nothing is overwritten.")}</p>
        <AnimatePresence>
          {note && (
            <m.p key={note.text} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} role="status" className={`mt-3 text-[14px] font-semibold ${note.bad ? "text-err" : "text-ok"}`}>
              {note.text}
            </m.p>
          )}
        </AnimatePresence>
      </section>

      <section className="mt-10 border-t border-rule pt-6" aria-labelledby="danger">
        <h2 id="danger" className="m-0 text-[15px] font-bold">
          {t("Start over")}
        </h2>
        {confirmAll ? (
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span className="text-[14px]">{t("Delete every photo, preset and recipe in the library? LUTs stay. This can't be undone.")}</span>
            <button
              type="button"
              className="btn sm bg-err text-white"
              onClick={async () => {
                await clearLibrary();
                setConfirmAll(false);
              }}
            >
              {t("Delete all")}
            </button>
            <button type="button" className="btn ghost sm" onClick={() => setConfirmAll(false)}>
              {t("Cancel")}
            </button>
          </div>
        ) : (
          <button type="button" className="btn ghost sm mt-2" onClick={() => setConfirmAll(true)}>
            {t("Delete the library")}
          </button>
        )}
      </section>
    </div>
  );
}

function PasteDialog({ open, n, onClose, onPaste }: { open: boolean; n: number; onClose: () => void; onPaste: (o: { geometry: boolean; masks: boolean; spots: boolean }) => void }) {
  const t = useT();
  const [geometry, setGeometry] = useState(false);
  const [masks, setMasks] = useState(true);
  const [spots, setSpots] = useState(false);
  const clip = open ? readClip() : null;
  const nSpots = clip?.edit.spots?.length ?? 0;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("Paste settings on {n} photos", { n })}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className="btn" onClick={() => onPaste({ geometry, masks, spots: spots && nSpots > 0 })}>
            {t("Paste")}
          </button>
        </>
      }
    >
      {clip && <p className="text-[14.5px]">{t("Settings copied from {name}: light, colour, curves, grading, effects, detail and the LUT layer.", { name: clip.from })}</p>}
      <label className="mt-3 flex min-h-10 items-center gap-2.5 text-[14.5px]">
        <input type="checkbox" checked={masks} onChange={(e) => setMasks(e.target.checked)} className="h-4 w-4 accent-[var(--accent-edge)]" />
        {t("Masks")}
      </label>
      <label className="flex min-h-10 items-center gap-2.5 text-[14.5px]">
        <input type="checkbox" checked={geometry} onChange={(e) => setGeometry(e.target.checked)} className="h-4 w-4 accent-[var(--accent-edge)]" />
        {t("Crop and rotation")}
      </label>
      {nSpots > 0 && (
        <label className="flex min-h-10 items-center gap-2.5 text-[14.5px]">
          <input type="checkbox" checked={spots} onChange={(e) => setSpots(e.target.checked)} className="h-4 w-4 accent-[var(--accent-edge)]" />
          <span>
            {t("Spot removal ({n})", { n: nSpots })}
            <span className="block text-[12.5px] text-ink-3">{t("For sensor dust, which sits in the same place on every photo. Replaces the spots already on them.")}</span>
          </span>
        </label>
      )}
      <p className="mt-2 text-[13px] text-ink-3">{t("Each photo keeps its history: undo in the editor takes a paste back.")}</p>
    </Modal>
  );
}

function LookDialog({ open, n, onClose, onPick }: { open: boolean; n: number; onClose: () => void; onPick: (l: Omit<Look, "amount">) => void }) {
  const t = useT();
  const presets = usePresets();
  const recipes = useRecipes();
  const opts: { group: string; id: string; look: Omit<Look, "amount"> }[] = [
    ...(presets ?? []).map((p) => ({ group: t("My presets"), id: p.id, look: { kind: "preset" as const, id: p.id, name: p.name, values: p.values } })),
    ...BUILTINS.map((b) => ({ group: t(b.mood), id: b.id, look: { kind: "preset" as const, id: b.id, name: t(b.name), values: b.values } })),
    ...(recipes ?? []).map((r) => ({ group: t("My recipes"), id: r.id, look: { kind: "recipe" as const, id: r.id, name: r.recipe.name, values: recipeToLook(r.recipe).values } })),
    ...STARTERS.map((r, i) => ({ group: t("Recipes"), id: `starter:${i}`, look: { kind: "recipe" as const, id: `starter:${i}`, name: r.name, values: recipeToLook(r).values } })),
  ];
  const [pick, setPick] = useState("");
  const chosen = opts.find((o) => o.id === pick) ?? opts[0];
  const groups = [...new Set(opts.map((o) => o.group))];
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("Apply a look to {n} photos", { n })}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className="btn" disabled={!chosen} onClick={() => chosen && onPick(chosen.look)}>
            {t("Apply")}
          </button>
        </>
      }
    >
      <label className="block text-[13.5px] font-semibold text-ink-2">
        {t("Look")}
        <select value={chosen?.id ?? ""} onChange={(e) => setPick(e.target.value)} className="mt-1.5 block w-full rounded-[10px] border border-rule bg-well px-2.5 py-2 text-[14.5px] font-normal text-ink">
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {opts
                .filter((o) => o.group === g)
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.look.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      <p className="mt-2 text-[13px] text-ink-3">{t("Applied at full strength on top of each photo's own adjustments. Change the strength per photo in the editor.")}</p>
    </Modal>
  );
}

function ExportManyDialog({ open, n, onClose, onExport }: { open: boolean; n: number; onClose: () => void; onExport: (o: ExportOptions) => void }) {
  const t = useT();
  const [type, setType] = useState<ExportOptions["type"]>("image/jpeg");
  const [size, setSize] = useState("Infinity");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("Export {n} photos", { n })}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className="btn" onClick={() => onExport({ type, quality: 90, size: +size })}>
            {t("Export as .zip")}
          </button>
        </>
      }
    >
      <div className="grid gap-3">
        <label className="block text-[13.5px] font-semibold text-ink-2">
          {t("Format")}
          <select value={type} onChange={(e) => setType(e.target.value as ExportOptions["type"])} className="mt-1.5 block w-full rounded-[10px] border border-rule bg-well px-2.5 py-2 text-[14.5px] font-normal text-ink">
            <option value="image/jpeg">JPEG</option>
            <option value="image/png">PNG</option>
            <option value="image/webp">WebP</option>
          </select>
        </label>
        <label className="block text-[13.5px] font-semibold text-ink-2">
          {t("Size")}
          <select value={size} onChange={(e) => setSize(e.target.value)} className="mt-1.5 block w-full rounded-[10px] border border-rule bg-well px-2.5 py-2 text-[14.5px] font-normal text-ink">
            <option value="Infinity">{t("Full size")}</option>
            <option value="4096">{t("{n} px on the long side", { n: 4096 })}</option>
            <option value="2048">{t("{n} px on the long side", { n: 2048 })}</option>
            <option value="1080">{t("{n} px on the long side (social)", { n: 1080 })}</option>
          </select>
        </label>
        <p className="text-[13px] text-ink-3">{t("One photo at a time, on this device. RAW files take a few seconds each at full size.")}</p>
      </div>
    </Modal>
  );
}
