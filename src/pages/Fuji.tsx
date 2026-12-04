import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { neutral } from "../edit/model";
import { geometryOnly, render } from "../edit/renderClient";
import { sampleCanvas } from "../edit/sample";
import { recipeToCube, recipeToText, recipeToXmp, TARGETS, type CompatLine, type Level, type Target } from "../fuji/convert";
import { parseAny, recipeFile, toOfr, type Found } from "../fuji/parse";
import { activeFields, CAMERA_GROUPS, CAMERAS, capsOf, DEFAULT_RECIPE, simById, fieldByKey, formatValue, normalizeRecipe, recipeToLook, STARTERS, type Field, type Recipe } from "../fuji/recipe";
import { photoCanvas } from "../lib/decode";
import { deleteRecipe, saveRecipe, useRecipes, type SavedRecipe } from "../lib/library";
import { download, safeFilename } from "../lib/store";
import { BeforeAfter } from "../components/BeforeAfter";
import { Icon } from "../components/icons";
import { Modal } from "../components/Modal";
import { PageHead } from "../components/PageHead";
import { Slider } from "../editor/Slider";
import { k, useMsg, useT } from "../i18n";
import { useGo } from "../i18n/link";
import { RAW_ACCEPT } from "../raw/raw";

const GROUP_TITLE: Record<Field["group"], string> = {
  film: k("Film simulation and tone"),
  wb: k("White balance"),
  color: k("Colour"),
  texture: k("Grain and detail"),
  shooting: k("Shooting notes"),
};
const TARGET_LABEL: Record<Target, [string, string]> = {
  fuji: [k("Fujifilm raw files (.RAF)"), k("Uses Adobe's camera-matching film simulation profile, then the recipe's settings. The closest match.")],
  raw: [k("Raw from another camera"), k("Emulates the film simulation with a curve, colour mixer and grading.")],
  rendered: [k("JPEG, HEIC or TIFF"), k("The same emulation, with white balance as a relative shift.")],
};
const LEVEL: Record<Level, [string, string]> = { close: [k("Close match"), "text-ok"], approximate: [k("Approximate"), "text-warn"], omitted: [k("Left out"), "text-ink-3"] };
const ACCEPT_FILE = ".fp1,.fp2,.fp3,.FP1,.FP2,.FP3,.json,.txt,application/json,text/plain";

export default function Fuji() {
  const t = useT();
  const msg = useMsg();
  const go = useGo();
  const saved = useRecipes();
  const [r, setR] = useState<Recipe>(() => ({ ...DEFAULT_RECIPE }));
  const [savedId, setSavedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [tags, setTags] = useState("");
  const [review, setReview] = useState<{ found: Found; ocr: boolean } | null>(null);
  const [paste, setPaste] = useState(false);
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null);
  const [ocrBusy, setOcrBusy] = useState<number | null>(null);
  const [target, setTarget] = useState<Target | "cube">("fuji");
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const shotIn = useRef<HTMLInputElement>(null);
  const photoIn = useRef<HTMLInputElement>(null);
  const camIn = useRef<HTMLInputElement>(null);

  const set = <K extends keyof Recipe>(key: K, v: Recipe[K]) => {
    setR((x) => normalizeRecipe({ ...x, [key]: v }));
    setDirty(true);
  };
  const load = (rec: Recipe, id: string | null, tagList: string[] = []) => {
    setR(normalizeRecipe(rec));
    setSavedId(id);
    setTags(tagList.join(", "));
    setDirty(false);
    setStatus(null);
  };

  const importText = (text: string, ocr = false) => {
    const found = parseAny(text, { ocr });
    if (!found) setStatus({ text: ocr ? t("No recipe settings were recognised in that screenshot. Try a sharper one, or type the values in.") : t("No recipe settings were recognised. Check the text, or set the values below."), bad: true });
    else setReview({ found, ocr });
  };
  const importFile = async (f: File) => importText(await f.text());
  const readShot = async (f: File) => {
    setOcrBusy(0);
    setStatus(null);
    try {
      const { readScreenshot } = await import("../fuji/ocr");
      const { found } = await readScreenshot(f, (p) => setOcrBusy(p));
      if (!found) setStatus({ text: t("No recipe settings were recognised in that screenshot. Try a sharper one, or type the values in."), bad: true });
      else setReview({ found, ocr: true });
    } catch (e) {
      setStatus({ text: t("Couldn't read the screenshot ({why}).", { why: msg(e instanceof Error ? e.message : String(e)) }), bad: true });
    } finally {
      setOcrBusy(null);
    }
  };

  // the settings a Fujifilm camera wrote into a photo (JPEG, HEIF or RAF)
  const readPhoto = async (f: File) => {
    setStatus(null);
    try {
      const { readCameraSettings } = await import("../fuji/exif");
      const cs = await readCameraSettings(f);
      setReview({ found: { values: { ...cs.recipe, name: f.name.replace(/\.[^.]+$/, "") }, found: cs.found as string[], source: "photo" }, ocr: false });
      // a RAF is the photo before the camera's look: preview the recipe on it
      if (/\.raf$/i.test(f.name)) photoCanvas(f, 1200).then((x) => setPhoto(x.canvas), () => {});
    } catch {
      setStatus({ text: t("That photo carries no Fujifilm settings. Use a JPEG, HEIF or RAF straight from the camera: editing and messaging apps often remove them."), bad: true });
    }
  };

  const save = async () => {
    const row = await saveRecipe({ id: savedId ?? crypto.randomUUID(), recipe: r, tags: tags.split(",").map((s) => s.trim()).filter(Boolean), favourite: false, source: { kind: "manual" } });
    setSavedId(row.id);
    setDirty(false);
    setStatus({ text: t("Saved to My Library.") });
    return row.id;
  };

  const report: CompatLine[] = useMemo(() => (target === "cube" ? recipeToCube(r, 9).report : recipeToXmp(r, target).report), [r, target]);
  const exportIt = () => {
    const base = safeFilename(r.name);
    if (target === "cube") download(recipeToCube(r, 33).cube, `${base}.cube`);
    else download(recipeToXmp(r, target).xmp, `${base}${target === "fuji" ? "" : target === "raw" ? " (emulated)" : " (JPEG)"}.xmp`, "application/rdf+xml");
  };
  const fieldsText = activeFields(r).filter((f) => f.type !== "text" || r[f.key]).map((f) => ({ label: f.label, value: f.type === "select" ? t(formatValue(f, r)) : formatValue(f, r) }));

  return (
    <div>
      <PageHead icon="film" title={t("Fuji Studio")} blurb={t("Build, read and convert Fujifilm film-simulation recipes, then use them in Lightroom, as a LUT or in the editor.")} />
      <p className="-mt-2 max-w-[66ch] text-[14px] text-ink-2">
        {t("Translating Fujifilm's in-camera rendering to another colour engine is an approximation, never a pixel-perfect copy. Each export says what carries over.")}
      </p>

      {/* import */}
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" className="btn ghost sm" onClick={() => setPaste(true)}>
          <Icon name="text" size={16} />
          {t("Paste recipe text")}
        </button>
        <button type="button" className="btn ghost sm" onClick={() => fileIn.current?.click()}>
          <Icon name="file" size={16} />
          {t("Open a file")}
        </button>
        <button type="button" className="btn ghost sm" onClick={() => camIn.current?.click()}>
          <Icon name="camera" size={16} />
          {t("Read a Fujifilm photo")}
        </button>
        <button type="button" className="btn ghost sm" onClick={() => shotIn.current?.click()} disabled={ocrBusy !== null}>
          <Icon name="scan" size={16} />
          {ocrBusy !== null ? t("Reading… {p}%", { p: Math.round(ocrBusy * 100) }) : t("Read a screenshot")}
        </button>
        <label className="sr-only" htmlFor="starter">
          {t("Start from a starter recipe")}
        </label>
        <select
          id="starter"
          value=""
          onChange={(e) => {
            const s = STARTERS[+e.target.value];
            if (s) load(s, null);
          }}
          className="btn ghost sm"
        >
          <option value="">{t("Start from a starter…")}</option>
          {STARTERS.map((s, i) => (
            <option key={s.name} value={i}>
              {s.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn ghost sm" onClick={() => load({ ...DEFAULT_RECIPE }, null)}>
          {t("New recipe")}
        </button>
        <input ref={fileIn} type="file" accept={ACCEPT_FILE} className="sr-only" onChange={(e) => (e.target.files?.[0] && importFile(e.target.files[0]), (e.target.value = ""))} />
        <input ref={shotIn} type="file" accept="image/*" className="sr-only" onChange={(e) => (e.target.files?.[0] && readShot(e.target.files[0]), (e.target.value = ""))} />
        <input ref={camIn} type="file" accept=".jpg,.jpeg,.raf,.hif,.heif,.heic,image/jpeg,image/heif" className="sr-only" onChange={(e) => (e.target.files?.[0] && readPhoto(e.target.files[0]), (e.target.value = ""))} />
      </div>
      <p className="mt-2 text-[12.5px] text-ink-3">{t("A Fujifilm photo (JPEG, HEIF or RAF straight from the camera) gives the settings it was taken with. Files: X RAW Studio profiles (.FP1, .FP2, .FP3), RAWDaddy or Open Fuji Recipe .json, or text. Screenshots are read on this device; the first time downloads the reader (about 11 MB).")}</p>
      <AnimatePresence>
        {status && (
          <m.p key={status.text} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="status" className={`mt-3 text-[14px] font-semibold ${status.bad ? "text-err" : "text-ok"}`}>
            {status.text}
          </m.p>
        )}
      </AnimatePresence>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* the recipe */}
        <section aria-label={t("Recipe")} className="card p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[13px] font-semibold text-ink-2 sm:col-span-2">
              {t("Name")}
              <input value={r.name} onChange={(e) => set("name", e.target.value)} className="mt-1 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[16px] font-bold text-ink" />
            </label>
            <label className="block text-[13px] font-semibold text-ink-2">
              {t("By")}
              <input value={r.author} onChange={(e) => set("author", e.target.value)} className="mt-1 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[14.5px] font-normal text-ink" />
            </label>
            <label className="block text-[13px] font-semibold text-ink-2">
              {t("Camera")}
              <select value={CAMERAS.includes(r.camera) ? r.camera : ""} onChange={(e) => e.target.value && set("camera", e.target.value)} className="mt-1 block w-full rounded-[10px] border border-rule bg-well px-2.5 py-2 text-[14.5px] font-normal text-ink">
                {CAMERA_GROUPS.map((g) => (
                  <optgroup key={g.gen} label={g.label}>
                    {g.models.map((c) => (
                      <option key={c} value={c}>
                        Fujifilm {c}
                      </option>
                    ))}
                  </optgroup>
                ))}
                {!CAMERAS.includes(r.camera) && <option value="">{r.camera || t("Other")}</option>}
              </select>
            </label>
          </div>
          <p className="mt-2 text-[12.5px] text-ink-3">{t("Only the settings this camera has are shown. Current firmware is assumed.")}</p>
          {!capsOf(r.camera).sims.includes(r.filmSim) && (
            <p className="mt-2 rounded-xl bg-warn-bg px-3 py-2 text-[13.5px] font-semibold text-warn">{t("{sim} isn't on the {camera}. The look still previews and exports.", { sim: simById(r.filmSim).name, camera: r.camera })}</p>
          )}

          {(["film", "wb", "color", "texture", "shooting"] as const).map((g) => {
            const fields = activeFields(r).filter((f) => f.group === g && f.key !== "camera");
            if (!fields.length) return null;
            return (
              <fieldset key={g} className="mt-5 border-t border-rule pt-4">
                <legend className="px-0 text-[14.5px] font-bold">{t(GROUP_TITLE[g])}</legend>
                <div className="mt-1 grid gap-x-6 sm:grid-cols-2">
                  {fields.map((f) => (
                    <FieldInput key={f.key} f={f} r={r} set={set} />
                  ))}
                </div>
              </fieldset>
            );
          })}

          <fieldset className="mt-5 border-t border-rule pt-4">
            <legend className="text-[14.5px] font-bold">{t("Notes")}</legend>
            <textarea value={r.notes} onChange={(e) => set("notes", e.target.value)} rows={3} className="mt-1 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[14.5px]" />
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block text-[13px] font-semibold text-ink-2">
                {t("Tags")}
                <input value={tags} onChange={(e) => (setTags(e.target.value), setDirty(true))} placeholder={t("e.g. street, warm")} className="mt-1 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[14.5px] font-normal text-ink" />
              </label>
              <label className="block text-[13px] font-semibold text-ink-2">
                {t("Source link")}
                <input value={r.sourceUrl} onChange={(e) => set("sourceUrl", e.target.value)} type="url" placeholder="https://" className="mt-1 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[14.5px] font-normal text-ink" />
              </label>
            </div>
          </fieldset>
        </section>

        {/* preview and export */}
        <aside className="space-y-5 lg:sticky lg:top-20 lg:self-start">
          <section className="card p-4" aria-label={t("Preview")}>
            <RecipePreview r={r} photo={photo} />
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
              <button type="button" className="min-h-9 font-semibold text-link hover:underline" onClick={() => photoIn.current?.click()}>
                {photo ? t("Try another photo") : t("Try it on one of your photos")}
              </button>
              {photo && (
                <button type="button" className="min-h-9 text-ink-3 hover:underline" onClick={() => setPhoto(null)}>
                  {t("Back to the sample scene")}
                </button>
              )}
              <input ref={photoIn} type="file" accept={"image/*," + RAW_ACCEPT} className="sr-only" onChange={async (e) => (e.target.files?.[0] && setPhoto((await photoCanvas(e.target.files[0], 1200)).canvas), (e.target.value = ""))} />
            </div>
            <p className="mt-1 text-[12.5px] text-ink-3">{t("An approximation of the camera's look, drawn with RAWDaddy's own colour engine.")}</p>
          </section>

          <section className="card p-4" aria-labelledby="use">
            <h2 id="use" className="m-0 text-[15.5px] font-bold">
              {t("Save and use")}
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn sm" onClick={save}>
                {savedId && !dirty ? t("Saved") : t("Save recipe")}
              </button>
              <button type="button" className="btn ghost sm" onClick={async () => go("editor", `?recipe=${encodeURIComponent(savedId && !dirty ? savedId : await save())}`)}>
                {t("Use in the editor")}
              </button>
            </div>

            <label className="mt-4 block text-[13px] font-semibold text-ink-2" htmlFor="target">
              {t("Export for")}
            </label>
            <select id="target" value={target} onChange={(e) => setTarget(e.target.value as Target | "cube")} className="mt-1 block w-full rounded-[10px] border border-rule bg-well px-2.5 py-2 text-[14.5px]">
              {TARGETS.map((x) => (
                <option key={x} value={x}>
                  {t("Lightroom preset")}: {t(TARGET_LABEL[x][0])}
                </option>
              ))}
              <option value="cube">{t("LUT (.cube) for video and other apps")}</option>
            </select>
            <p className="mt-1.5 text-[12.5px] text-ink-3">{target === "cube" ? t("Colour only: a 3D LUT can't hold grain, clarity, sharpening or noise reduction.") : t(TARGET_LABEL[target][1])}</p>
            <button type="button" className="btn sm mt-3 w-full" onClick={exportIt}>
              <Icon name="download" size={16} />
              {target === "cube" ? t("Download .cube") : t("Download .xmp")}
            </button>
            <table className="mt-3 w-full border-collapse text-[12.5px]">
              <caption className="pb-1 text-left text-[12.5px] font-semibold text-ink-2">{t("What carries over")}</caption>
              <tbody>
                {report.map((l, i) => (
                  <tr key={i} className="border-t border-rule align-top">
                    <td className="py-1.5 pr-2 font-semibold">{t(l.setting)}</td>
                    <td className={`whitespace-nowrap py-1.5 pr-2 font-semibold ${LEVEL[l.level][1]}`}>{t(LEVEL[l.level][0])}</td>
                    <td className="py-1.5 text-ink-2">{t(l.note)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-rule pt-3 text-[13px]">
              <button type="button" className="min-h-9 font-semibold text-link hover:underline" onClick={() => download(recipeFile(r), `${safeFilename(r.name)}.recipe.json`, "application/json")}>
                {t("Recipe file (.json)")}
              </button>
              <button type="button" className="min-h-9 font-semibold text-link hover:underline" onClick={() => download(JSON.stringify(toOfr(r), null, 2), `${safeFilename(r.name)}.ofr.json`, "application/json")}>
                {t("Open Fuji Recipe (.json)")}
              </button>
              <button
                type="button"
                className="min-h-9 font-semibold text-link hover:underline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(recipeToText(r, fieldsText));
                    setStatus({ text: t("Copied as text.") });
                  } catch {
                    setStatus({ text: t("Couldn't copy. Your browser blocked the clipboard."), bad: true });
                  }
                }}
              >
                {t("Copy as text")}
              </button>
            </div>
          </section>
        </aside>
      </div>

      {saved && saved.length > 0 && (
        <section className="mt-10" aria-labelledby="myrec">
          <h2 id="myrec" className="wide text-xl">
            {t("My recipes")}
          </h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {saved.map((s) => (
              <SavedRow key={s.id} s={s} active={s.id === savedId} onOpen={() => load(s.recipe, s.id, s.tags)} />
            ))}
          </ul>
        </section>
      )}

      <Modal open={paste} onClose={() => setPaste(false)} title={t("Paste recipe text")}>
        <PasteBox
          onRead={(text) => {
            setPaste(false);
            importText(text);
          }}
        />
      </Modal>
      <ReviewDialog
        review={review}
        onClose={() => setReview(null)}
        onUse={(values, name) => {
          const next = normalizeRecipe({ ...DEFAULT_RECIPE, ...values, name: name || values.name || DEFAULT_RECIPE.name });
          load(next, null);
          setDirty(true);
          setReview(null);
          setStatus({ text: t("Recipe read. Check the values, then save it.") });
        }}
      />
    </div>
  );
}

function FieldInput({ f, r, set }: { f: Field; r: Recipe; set: <K extends keyof Recipe>(k: K, v: Recipe[K]) => void }) {
  const t = useT();
  if (f.type === "select")
    return (
      <label className="block py-1.5 text-[13.5px] text-ink-2">
        {t(f.label)}
        <select value={r[f.key] as string} onChange={(e) => set(f.key, e.target.value as never)} className="mt-1 block w-full rounded-[10px] border border-rule bg-well px-2.5 py-2 text-[14.5px] text-ink">
          {f.options!.filter(([v]) => f.key !== "filmSim" || v === r.filmSim || capsOf(r.camera).sims.includes(v)).map(([v, l]) => (
            <option key={v} value={v}>
              {f.key === "filmSim" ? l : t(l)}
            </option>
          ))}
        </select>
      </label>
    );
  if (f.type === "number")
    return (
      <Slider
        label={t(f.label)}
        value={r[f.key] as number}
        min={f.min!}
        max={f.max!}
        step={f.step}
        neutral={f.key === "kelvin" ? 5500 : 0}
        onChange={(v) => set(f.key, v as never)}
        format={() => formatValue(f, r)}
      />
    );
  return (
    <label className="block py-1.5 text-[13.5px] text-ink-2">
      {t(f.label)}
      <input value={r[f.key] as string} onChange={(e) => set(f.key, e.target.value as never)} className="mt-1 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[14.5px] text-ink" />
    </label>
  );
}

function RecipePreview({ r, photo }: { r: Recipe; photo: HTMLCanvasElement | null }) {
  const t = useT();
  const [pair, setPair] = useState<{ before: ImageData; after: ImageData } | null>(null);
  useEffect(() => {
    let live = true;
    const src = photo ?? sampleCanvas(720, 480);
    const p = { ...neutral(), ...recipeToLook(r).values };
    const id = setTimeout(async () => {
      const after = await render(src, src.width, src.height, p, 900);
      const before = geometryOnly(src, src.width, src.height, neutral(), 900);
      if (live) setPair({ before, after });
    }, 120);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [r, photo]);
  return pair ? <BeforeAfter before={pair.before} after={pair.after} className="rounded-lg" label={t("Compare original and recipe")} /> : <div className="shimmer aspect-[3/2] rounded-lg bg-well" aria-hidden />;
}

function SavedRow({ s, active, onOpen }: { s: SavedRecipe; active: boolean; onOpen: () => void }) {
  const t = useT();
  const sim = fieldByKey("filmSim")!.options!.find((o) => o[0] === s.recipe.filmSim)?.[1];
  const [confirm, setConfirm] = useState(false);
  return (
    <li className={`card flex items-center gap-3 p-3 ${active ? "ring-2 ring-[var(--accent-edge)]" : ""}`}>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-[14.5px] font-bold">{s.recipe.name}</span>
        <span className="block truncate text-[12.5px] text-ink-3">
          {sim}
          {s.tags.length ? ` · ${s.tags.join(", ")}` : ""}
        </span>
      </button>
      {confirm ? (
        <button type="button" className="min-h-9 text-[13px] font-semibold text-err hover:underline" onClick={() => deleteRecipe(s.id)}>
          {t("Delete for good")}
        </button>
      ) : (
        <button type="button" className="grid h-9 w-9 place-items-center rounded-[10px] text-ink-3 hover:bg-well hover:text-err" onClick={() => setConfirm(true)} aria-label={t("Delete {name}", { name: s.recipe.name })}>
          <Icon name="trash" size={17} />
        </button>
      )}
    </li>
  );
}

function PasteBox({ onRead }: { onRead: (s: string) => void }) {
  const t = useT();
  const [text, setText] = useState("");
  return (
    <div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={10}
        placeholder={"Film Simulation: Classic Chrome\nDynamic Range: DR200\nWhite Balance: Daylight, +2 Red & -4 Blue\nHighlight: -1\nShadow: +1\nColor: +2\n…"}
        className="block w-full rounded-[10px] border border-rule bg-well px-3 py-2 font-mono text-[13px]"
      />
      <p className="mt-2 text-[12.5px] text-ink-3">{t("“Label: value” lines, as recipe sites and notes write them. A share code works too.")}</p>
      <button type="button" className="btn mt-3" disabled={!text.trim()} onClick={() => onRead(text)}>
        {t("Read recipe")}
      </button>
    </div>
  );
}

function ReviewDialog({ review, onClose, onUse }: { review: { found: Found; ocr: boolean } | null; onClose: () => void; onUse: (v: Partial<Recipe>, name: string) => void }) {
  const t = useT();
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [name, setName] = useState("");
  const [last, setLast] = useState<Found | null>(null);
  if (review && review.found !== last) {
    setLast(review.found);
    setKeep(new Set(review.found.found));
    setName(review.found.values.name ?? "");
  }
  const v = review?.found.values ?? {};
  const shown = review ? review.found.found.filter((k) => fieldByKey(k)) : [];
  const preview = normalizeRecipe({ ...DEFAULT_RECIPE, ...v });
  const SOURCE: Record<Found["source"], string> = { text: t("text"), screenshot: t("screenshot"), fp: t("X RAW Studio profile"), json: t("recipe file"), ofr: t("Open Fuji Recipe file"), share: t("share code"), photo: t("Fujifilm photo") };
  return (
    <Modal
      open={!!review}
      onClose={onClose}
      title={t("Check the recipe")}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className="btn" onClick={() => onUse(Object.fromEntries(Object.entries(v).filter(([k]) => keep.has(k) || !fieldByKey(k))) as Partial<Recipe>, name)}>
            {t("Use these values")}
          </button>
        </>
      }
    >
      {review && (
        <>
          <p className="m-0 text-[14px] text-ink-2">
            {t("Read from a {source}: {n} settings found.", { source: SOURCE[review.found.source], n: shown.length })}{" "}
            {review.ocr && <strong className="text-warn">{t("Screenshots can be misread: check each value against the original.")}</strong>}
          </p>
          <label className="mt-3 block text-[13px] font-semibold text-ink-2">
            {t("Name")}
            <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[15px] font-normal text-ink" />
          </label>
          <ul className="mt-3 divide-y divide-rule border-y border-rule">
            {shown.map((key) => {
              const f = fieldByKey(key)!;
              return (
                <li key={key} className="flex items-center gap-3 py-2 text-[14px]">
                  <input type="checkbox" checked={keep.has(key)} onChange={(e) => setKeep((s) => (e.target.checked ? new Set([...s, key]) : new Set([...s].filter((x) => x !== key))))} className="h-4 w-4 accent-[var(--link)]" aria-label={t(f.label)} />
                  <span className="flex-1 text-ink-2">{t(f.label)}</span>
                  <span className="font-semibold">{f.type === "select" && f.key !== "filmSim" ? t(formatValue(f, preview)) : formatValue(f, preview)}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-[12.5px] text-ink-3">{t("Untick anything that looks wrong; it keeps the default. You can change every value afterwards.")}</p>
        </>
      )}
    </Modal>
  );
}
