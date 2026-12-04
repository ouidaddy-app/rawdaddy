import { useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { writeCube } from "../engine/lut";
import { BUILTINS, MOODS } from "../edit/builtins";
import { bakeLut } from "../edit/color";
import { changedKeys, groupOf, neutral, normalizePartial, type EditParams, type Group } from "../edit/model";
import { sampleCanvas } from "../edit/sample";
import { readPreset, writePreset, type ImportResult, type Status } from "../edit/xmpPreset";
import { photoCanvas } from "../lib/decode";
import { deletePreset, PRESET_FORMAT, presetFile, savePreset, updatePreset, usePresets, type SavedPreset } from "../lib/library";
import { download, safeFilename } from "../lib/store";
import { Icon } from "../components/icons";
import { Modal } from "../components/Modal";
import { PageHead } from "../components/PageHead";
import { GROUP_LABEL } from "../editor/SavePresetDialog";
import { thumbSource, useLookThumb, type ThumbSource } from "../editor/thumbs";
import { useMsg, useT } from "../i18n";
import { useGo } from "../i18n/link";
import { RAW_ACCEPT } from "../raw/raw";

type Card = { id: string; name: string; values: Partial<EditParams>; builtin: boolean; blurb?: string; saved?: SavedPreset };

const STATUS_STYLE: Record<Status, string> = { mapped: "text-ok", approximated: "text-warn", unsupported: "text-err", ignored: "text-ink-3" };

function groupsOf(values: Partial<EditParams>): Group[] {
  return [...new Set(changedKeys(values).map(groupOf))];
}

export default function Presets() {
  const t = useT();
  const msg = useMsg();
  const go = useGo();
  const saved = usePresets();
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [onlyFav, setOnlyFav] = useState(false);
  const [preview, setPreview] = useState<ThumbSource | null>(null);
  const [reports, setReports] = useState<{ file: string; result?: ImportResult; error?: string }[] | null>(null);
  const [renaming, setRenaming] = useState<SavedPreset | null>(null);
  const files = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const sample = useMemo(() => (typeof document === "undefined" ? null : thumbSource("sample", sampleCanvas(), 240)), []);
  const src = preview ?? sample;

  const importFiles = async (list: FileList) => {
    const out: { file: string; result?: ImportResult; error?: string }[] = [];
    for (const f of Array.from(list)) {
      try {
        const text = await f.text();
        if (/\.json$/i.test(f.name) || text.trim().startsWith("{")) {
          const o = JSON.parse(text);
          if (o?.format !== PRESET_FORMAT) throw new Error("That file isn't a Lightroom preset.");
          const values = normalizePartial(o.values);
          await savePreset({ id: crypto.randomUUID(), name: String(o.name ?? f.name), values, groups: groupsOf(values), tags: Array.isArray(o.tags) ? o.tags.map(String) : [], favourite: false, source: { kind: "json", file: f.name } });
          out.push({ file: f.name, result: { name: String(o.name ?? f.name), group: "", values, report: [], format: "xmp" } });
          continue;
        }
        const r = readPreset(text, f.name);
        await savePreset({
          id: crypto.randomUUID(),
          name: r.name,
          values: r.values,
          groups: groupsOf(r.values),
          tags: r.group ? [r.group] : [],
          favourite: false,
          source: { kind: r.format, file: f.name, original: text.length < 400_000 ? text : undefined, report: r.report },
        });
        out.push({ file: f.name, result: r });
      } catch (e) {
        out.push({ file: f.name, error: msg(e instanceof Error ? e.message : String(e)) });
      }
    }
    setReports(out);
  };

  const cards: Card[] = useMemo(() => {
    const mine = (saved ?? []).map((p) => ({ id: p.id, name: p.name, values: p.values, builtin: false, saved: p }));
    return mine;
  }, [saved]);
  const tags = [...new Set((saved ?? []).flatMap((p) => p.tags))].sort();
  const q = query.trim().toLowerCase();
  const match = (c: Card) => (!q || c.name.toLowerCase().includes(q) || c.saved?.tags.some((x) => x.toLowerCase().includes(q))) && (!tag || c.saved?.tags.includes(tag)) && (!onlyFav || c.saved?.favourite);
  const builtins = BUILTINS.map((b) => ({ id: b.id, name: t(b.name), values: b.values, builtin: true, blurb: t(b.blurb), mood: b.mood })).filter((c) => !onlyFav && !tag && (!q || c.name.toLowerCase().includes(q)));

  return (
    <div>
      <PageHead
        icon="presets"
        title={t("Preset Studio")}
        blurb={t("Looks you can reuse on any photo: RAWDaddy's own, your Lightroom presets, and presets you make in the editor.")}
        actions={
          <>
            <button type="button" className="btn sm" onClick={() => files.current?.click()}>
              <Icon name="upload" size={16} />
              {t("Import presets")}
            </button>
            <input ref={files} type="file" multiple accept=".xmp,.lrtemplate,.json,application/rdf+xml" className="sr-only" onChange={(e) => (e.target.files?.length && importFiles(e.target.files), (e.target.value = ""))} />
          </>
        }
      />
      <p className="-mt-2 max-w-[64ch] text-[14px] text-ink-2">
        {t("Lightroom and Camera Raw presets (.xmp, .lrtemplate) are read here; each import shows what carried over, what's approximate and what was left out. The original file is kept with the preset.")}
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="psearch">
          {t("Search presets")}
        </label>
        <input id="psearch" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search presets")} className="min-w-0 flex-1 rounded-xl border border-rule bg-panel px-3 py-2.5 text-[15px] sm:max-w-xs" />
        <button type="button" aria-pressed={onlyFav} onClick={() => setOnlyFav(!onlyFav)} className={`btn sm ${onlyFav ? "" : "ghost"}`}>
          <Icon name="star" size={15} />
          {t("Favourites")}
        </button>
        {tags.map((x) => (
          <button key={x} type="button" aria-pressed={tag === x} onClick={() => setTag(tag === x ? null : x)} className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold ${tag === x ? "border-transparent bg-action text-action-ink" : "border-rule text-ink-2"}`}>
            {x}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-2 text-[13px] text-ink-3">
          {t("Preview on")}
          <button type="button" className={`rounded-full border px-3 py-1.5 font-semibold ${!preview ? "border-transparent bg-well text-ink" : "border-rule"}`} onClick={() => setPreview(null)}>
            {t("Sample scene")}
          </button>
          <button type="button" className={`rounded-full border px-3 py-1.5 font-semibold ${preview ? "border-transparent bg-well text-ink" : "border-rule"}`} onClick={() => photo.current?.click()}>
            {t("My photo")}
          </button>
          <input
            ref={photo}
            type="file"
            accept={"image/*," + RAW_ACCEPT}
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) setPreview(thumbSource(`photo:${f.name}:${f.size}:${f.lastModified}`, (await photoCanvas(f, 600)).canvas, 240));
            }}
          />
        </span>
      </div>

      {saved && cards.filter(match).length > 0 && (
        <section className="mt-8" aria-labelledby="mine">
          <h2 id="mine" className="wide text-xl">
            {t("My presets")}
          </h2>
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            <AnimatePresence initial={false}>
              {cards.filter(match).map((c) => (
                <PresetCard key={c.id} c={c} src={src} onApply={() => go("editor", `?preset=${encodeURIComponent(c.id)}`)} onRename={() => setRenaming(c.saved!)} onReport={() => c.saved?.source?.report && setReports([{ file: c.saved.source.file ?? c.name, result: { name: c.name, group: "", values: c.values, report: c.saved.source.report, format: "xmp" } }])} />
              ))}
            </AnimatePresence>
          </ul>
        </section>
      )}
      {saved && saved.length === 0 && !q && (
        <div className="plate mt-8 px-6 py-8 text-center">
          <p className="text-[16px] font-bold">{t("No presets of your own yet")}</p>
          <p className="mt-1 text-[14px] text-ink-2">{t("Import Lightroom presets, or save one from the editor with Look › Save as preset.")}</p>
        </div>
      )}

      {MOODS.map((mood) => {
        const list = builtins.filter((b) => b.mood === mood);
        if (!list.length) return null;
        return (
          <section key={mood} className="mt-8" aria-label={t(mood)}>
            <h2 className="wide text-xl">{t(mood)}</h2>
            <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {list.map((c) => (
                <PresetCard key={c.id} c={c} src={src} onApply={() => go("editor", `?preset=${encodeURIComponent(c.id)}`)} />
              ))}
            </ul>
          </section>
        );
      })}

      <ImportReport reports={reports} onClose={() => setReports(null)} />
      <RenameDialog preset={renaming} onClose={() => setRenaming(null)} />
    </div>
  );
}

function PresetCard({ c, src, onApply, onRename, onReport }: { c: Card; src: ThumbSource | null; onApply: () => void; onRename?: () => void; onReport?: () => void }) {
  const t = useT();
  const params = useMemo(() => ({ ...neutral(), ...c.values }), [c.values]);
  const url = useLookThumb(src, `${c.id}:${c.saved?.updatedAt ?? 0}`, params);
  const groups = groupsOf(c.values);
  const report = c.saved?.source?.report;
  const counts = report ? { approximated: report.filter((l) => l.status === "approximated").length, unsupported: report.filter((l) => l.status === "unsupported").length } : null;
  const exp = (kind: "json" | "xmp" | "cube") => {
    const name = safeFilename(c.name);
    if (kind === "json") download(presetFile({ name: c.name, values: c.values, groups, tags: c.saved?.tags ?? [] }), `${name}.rdpreset.json`, "application/json");
    if (kind === "xmp") download(writePreset(c.values, { name: c.name }), `${name}.xmp`, "application/rdf+xml");
    if (kind === "cube") download(writeCube(Float64Array.from(bakeLut(params, 33)), 33, c.name), `${name}.cube`);
  };
  return (
    <m.li layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} className="card flex flex-col overflow-hidden p-0">
      <button type="button" onClick={onApply} className="group relative block aspect-[3/2] w-full overflow-hidden bg-well" aria-label={t("Open {name} in the editor", { name: c.name })}>
        {url && <img src={url} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />}
        <span className="absolute bottom-2 right-2 rounded-full bg-black/55 px-2.5 py-1 text-[12px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">{t("Use in editor")}</span>
      </button>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <div className="flex items-start gap-1.5">
          <p className="m-0 min-w-0 flex-1 truncate text-[14.5px] font-bold" title={c.name}>
            {c.name}
          </p>
          {c.saved && (
            <button
              type="button"
              onClick={() => updatePreset(c.saved!.id, { favourite: !c.saved!.favourite })}
              aria-pressed={c.saved.favourite}
              aria-label={c.saved.favourite ? t("Remove from favourites") : t("Add to favourites")}
              className={`-mr-1 -mt-1 grid h-8 w-8 place-items-center rounded-lg ${c.saved.favourite ? "text-[var(--link)]" : "text-ink-3 hover:text-ink"}`}
            >
              <Icon name="star" size={16} className={c.saved.favourite ? "[&_path]:fill-current" : ""} />
            </button>
          )}
        </div>
        {c.blurb && <p className="m-0 text-[12.5px] leading-snug text-ink-2">{c.blurb}</p>}
        {counts && (counts.approximated > 0 || counts.unsupported > 0) && (
          <button type="button" onClick={onReport} className="self-start text-left text-[12px] text-ink-3 underline decoration-[var(--line-strong)] underline-offset-2 hover:text-ink">
            {t("{a} approximate, {u} left out", { a: counts.approximated, u: counts.unsupported })}
          </button>
        )}
        {c.saved && c.saved.tags.length > 0 && <p className="m-0 truncate text-[12px] text-ink-3">{c.saved.tags.join(" · ")}</p>}
        <div className="mt-auto flex items-center gap-1 pt-1.5">
          <button type="button" className="btn ghost sm flex-1" onClick={onApply}>
            {t("Use")}
          </button>
          <details className="relative">
            <summary className="grid h-9 w-9 cursor-pointer list-none place-items-center rounded-[10px] border border-rule text-ink-2 marker:hidden hover:bg-well [&::-webkit-details-marker]:hidden" aria-label={t("More")}>
              <Icon name="more" size={18} />
            </summary>
            <div className="card absolute bottom-full right-0 z-20 mb-1.5 grid min-w-52 gap-0.5 p-1.5 shadow-[var(--shadow-lg)]">
              <MenuItem onClick={() => exp("xmp")}>{t("Download Lightroom preset (.xmp)")}</MenuItem>
              <MenuItem onClick={() => exp("cube")}>{t("Download LUT (.cube)")}</MenuItem>
              <MenuItem onClick={() => exp("json")}>{t("Download RAWDaddy preset (.json)")}</MenuItem>
              <div className="my-1 border-t border-rule" />
              <MenuItem
                onClick={() =>
                  savePreset({ id: crypto.randomUUID(), name: t("{name} copy", { name: c.name }), values: c.values, groups, tags: c.saved?.tags ?? [], favourite: false, source: { kind: "builtin-copy" } })
                }
              >
                {t("Duplicate")}
              </MenuItem>
              {c.saved && <MenuItem onClick={onRename!}>{t("Rename and tag")}</MenuItem>}
              {c.saved?.source?.original && (
                <MenuItem onClick={() => download(c.saved!.source!.original!, c.saved!.source!.file ?? `${safeFilename(c.name)}.xmp`, "application/rdf+xml")}>{t("Download the original file")}</MenuItem>
              )}
              {c.saved && (
                <MenuItem danger onClick={() => deletePreset(c.saved!.id)}>
                  {t("Delete")}
                </MenuItem>
              )}
            </div>
          </details>
        </div>
      </div>
    </m.li>
  );
}

function MenuItem({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
        onClick();
      }}
      className={`rounded-[10px] px-3 py-2 text-left text-[13.5px] font-semibold hover:bg-well ${danger ? "text-err" : ""}`}
    >
      {children}
    </button>
  );
}

function ImportReport({ reports, onClose }: { reports: { file: string; result?: ImportResult; error?: string }[] | null; onClose: () => void }) {
  const t = useT();
  const msg = useMsg();
  const label: Record<Status, string> = { mapped: t("Carried over"), approximated: t("Approximate"), unsupported: t("Left out"), ignored: t("Not a setting") };
  const [showIgnored, setShowIgnored] = useState(false);
  return (
    <Modal open={!!reports} onClose={onClose} title={t("Import report")} wide footer={<button type="button" className="btn" onClick={onClose}>{t("Done")}</button>}>
      {reports?.map((r) => (
        <section key={r.file} className="mb-6 last:mb-0">
          <h3 className="m-0 text-[15px] font-bold">
            {r.result?.name ?? r.file} <span className="font-normal text-ink-3">· {r.file}</span>
          </h3>
          {r.error ? (
            <p className="mt-1 text-[14px] text-err">{r.error}</p>
          ) : r.result && r.result.report.length ? (
            <>
              <p className="mt-1 flex flex-wrap gap-x-4 text-[13.5px]">
                {(["mapped", "approximated", "unsupported"] as const).map((s) => (
                  <span key={s} className={`font-semibold ${STATUS_STYLE[s]}`}>
                    {label[s]}: {r.result!.report.filter((l) => l.status === s).length}
                  </span>
                ))}
              </p>
              <table className="mt-2 w-full border-collapse text-[13px]">
                <tbody>
                  {r.result.report
                    .filter((l) => showIgnored || l.status !== "ignored")
                    .sort((a, b) => ["unsupported", "approximated", "mapped", "ignored"].indexOf(a.status) - ["unsupported", "approximated", "mapped", "ignored"].indexOf(b.status))
                    .map((l, i) => (
                      <tr key={i} className="border-t border-rule align-top">
                        <td className="py-1.5 pr-3 font-mono text-[12.5px]">{l.field}</td>
                        <td className="max-w-[9rem] truncate py-1.5 pr-3 text-ink-2">{l.value}</td>
                        <td className={`whitespace-nowrap py-1.5 pr-3 font-semibold ${STATUS_STYLE[l.status]}`}>{label[l.status]}</td>
                        <td className="py-1.5 text-ink-2">{l.note ? msg(l.note) : ""}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </>
          ) : (
            <p className="mt-1 text-[14px] text-ok">{t("Imported.")}</p>
          )}
        </section>
      ))}
      <label className="mt-2 flex items-center gap-2 text-[13px] text-ink-3">
        <input type="checkbox" checked={showIgnored} onChange={(e) => setShowIgnored(e.target.checked)} className="accent-[var(--link)]" />
        {t("Show names, version numbers and other non-settings")}
      </label>
    </Modal>
  );
}

function RenameDialog({ preset, onClose }: { preset: SavedPreset | null; onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [tags, setTags] = useState("");
  const [last, setLast] = useState<string | null>(null);
  if (preset && last !== preset.id) {
    setLast(preset.id);
    setName(preset.name);
    setTags(preset.tags.join(", "));
  }
  const save = async () => {
    if (!preset) return;
    await updatePreset(preset.id, { name: name.trim() || preset.name, tags: tags.split(",").map((s) => s.trim()).filter(Boolean) });
    onClose();
  };
  return (
    <Modal
      open={!!preset}
      onClose={() => (setLast(null), onClose())}
      title={t("Rename and tag")}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className="btn" onClick={save}>
            {t("Save")}
          </button>
        </>
      }
    >
      <label className="block text-[13.5px] font-semibold text-ink-2">
        {t("Name")}
        <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[15px] font-normal text-ink" />
      </label>
      <label className="mt-4 block text-[13.5px] font-semibold text-ink-2">
        {t("Tags")} <span className="font-normal text-ink-3">({t("optional, separated by commas")})</span>
        <input value={tags} onChange={(e) => setTags(e.target.value)} className="mt-1.5 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[15px] font-normal text-ink" />
      </label>
      {preset && (
        <p className="mt-4 text-[13px] text-ink-3">
          {t("Includes")}: {groupsOf(preset.values).map((g) => t(GROUP_LABEL[g])).join(", ") || "—"}
        </p>
      )}
    </Modal>
  );
}
