import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatePresence, m } from "motion/react";
import { BUILTINS } from "../edit/builtins";
import { emptyEdit, type Edit, type EditParams } from "../edit/model";
import { recipeToLook, STARTERS } from "../fuji/recipe";
import { photoCanvas } from "../lib/decode";
import { DEFAULT_RAW } from "../raw/dev";
import { isRawFile, RAW_ACCEPT } from "../raw/raw";
import { allPresets, allRecipes, createProject, getProject, useProjects, type Project } from "../lib/library";
import { allLuts } from "../lib/store";
import { PageHead } from "../components/PageHead";
import { Workspace } from "../editor/Workspace";
import { dateFmt, useLocale, useMsg, useT } from "../i18n";
import { useGo } from "../i18n/link";
import { EDITOR_FAQ } from "../seo";

const ACCEPT = ".xmp,image/jpeg,image/png,image/webp,image/heic,image/heif,image/tiff,.heic,.heif,.tif,.tiff,.jpg,.jpeg,.png,.webp," + RAW_ACCEPT;

/**
 * A project for one photo: RAW files are read for their size and the camera's preview, not developed.
 * A Lightroom sidecar chosen with a RAW file (same name, .xmp) starts its edit.
 */
export async function importPhoto(file: File, sidecar?: File): Promise<Project> {
  if (await isRawFile(file)) {
    const { rawInfo } = await import("../raw/raw");
    const info = await rawInfo(file);
    const s = info.preview ? await photoCanvas(info.preview, 360) : await photoCanvas(file, 360, { dev: DEFAULT_RAW });
    const thumb = s.canvas.toDataURL("image/jpeg", 0.78);
    let edit = emptyEdit(DEFAULT_RAW);
    if (sidecar) {
      const { readSidecar } = await import("../edit/lightroom");
      edit = readSidecar(await sidecar.text(), sidecar.name, { width: info.width, height: info.height, cameraFlip: info.flip, asShot: info.asShot, base: edit }).edit;
    }
    return createProject(file, { width: info.width, height: info.height, thumb, edit });
  }
  const s = await photoCanvas(file, 360);
  const thumb = s.canvas.toDataURL("image/jpeg", 0.78);
  return createProject(file, { width: s.fullWidth, height: s.fullHeight, thumb, edit: emptyEdit() });
}
type Start = { look: { kind: "preset" | "recipe"; id: string; name: string; values: Partial<EditParams> } | null; lut: Edit["lut"] };

/** The look the address asks for (?preset=, ?recipe=, ?lut=), if it still exists. */
async function startFrom(q: URLSearchParams, t: (s: string) => string): Promise<Start | null> {
  const preset = q.get("preset"), recipe = q.get("recipe"), lut = q.get("lut");
  if (preset) {
    const b = BUILTINS.find((x) => x.id === preset);
    if (b) return { look: { kind: "preset", id: b.id, name: t(b.name), values: b.values }, lut: null };
    const p = (await allPresets()).find((x) => x.id === preset);
    if (p) return { look: { kind: "preset", id: p.id, name: p.name, values: p.values }, lut: null };
  }
  if (recipe) {
    const starter = /^starter:(\d+)$/.exec(recipe);
    const r = starter ? STARTERS[+starter[1]] : (await allRecipes()).find((x) => x.id === recipe)?.recipe;
    if (r) return { look: { kind: "recipe", id: recipe, name: r.name, values: recipeToLook(r).values }, lut: null };
  }
  if (lut) {
    const l = (await allLuts()).find((x) => x.id === lut);
    if (l) return { look: null, lut: { id: l.id, name: l.name, amount: 1 } };
  }
  return null;
}

export default function Editor() {
  const t = useT();
  const msg = useMsg();
  const go = useGo();
  const [q, setQ] = useSearchParams();
  const id = q.get("p");
  const [project, setProject] = useState<Project | null>(null);
  const [start, setStart] = useState<Start | null | undefined>(undefined);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let live = true;
    startFrom(q, t).then((s) => live && setStart(s));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.get("preset"), q.get("recipe"), q.get("lut")]);

  useEffect(() => {
    let live = true;
    setMissing(false);
    if (!id) return setProject(null);
    getProject(id).then((p) => {
      if (!live) return;
      if (!p) setMissing(true);
      setProject(p ?? null);
    });
    return () => {
      live = false;
    };
  }, [id]);

  // a look from the address is applied once, then dropped from the address
  useEffect(() => {
    if (project && start && (q.get("preset") || q.get("recipe") || q.get("lut"))) {
      const next = new URLSearchParams({ p: project.id });
      const timer = setTimeout(() => setQ(next, { replace: true }), 50);
      return () => clearTimeout(timer);
    }
  }, [project, start, q, setQ]);

  const asks = !!(q.get("preset") || q.get("recipe") || q.get("lut"));
  if (id && project && project.id === id && !(asks && start === undefined)) {
    const seeded = start?.lut ? { ...project, edit: { ...project.edit, lut: start.lut } } : project;
    return <Workspace key={project.id} project={seeded} startLook={start?.look ?? null} />;
  }
  if (id && !missing) return <p className="py-20 text-center text-ink-3">{t("Loading…")}</p>;
  return <Landing pending={start ?? null} missing={missing} onOpen={(p) => go("editor", `?p=${p.id}${q.get("preset") ? `&preset=${q.get("preset")}` : ""}${q.get("recipe") ? `&recipe=${q.get("recipe")}` : ""}${q.get("lut") ? `&lut=${q.get("lut")}` : ""}`)} msg={msg} />;
}

function Landing({ pending, missing, onOpen, msg }: { pending: Start | null; missing: boolean; onOpen: (p: Project) => void; msg: (s: string) => string }) {
  const t = useT();
  const locale = useLocale();
  const projects = useProjects();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [added, setAdded] = useState<{ done: number; of: number } | null>(null);
  const pendingName = pending?.look?.name ?? pending?.lut?.name;

  // one photo opens in the editor; several are added to the library, ready for batch edits
  const open = async (list: FileList | File[] | null | undefined) => {
    const all = Array.from(list ?? []);
    // Lightroom sidecars travel with their RAW files: DSCF0630.xmp goes with DSCF0630.RAF
    const xmps = new Map(all.filter((f) => /\.xmp$/i.test(f.name)).map((f) => [f.name.replace(/\.[^.]+$/, "").toLowerCase(), f]));
    const files = all.filter((f) => !/\.xmp$/i.test(f.name));
    const sidecarOf = (f: File) => xmps.get(f.name.replace(/\.[^.]+$/, "").toLowerCase());
    if (!files.length) {
      if (xmps.size) setErr(t("Choose the RAW files with their .xmp sidecars, or open a photo and use Look › Apply Lightroom settings."));
      return;
    }
    setErr(null);
    setBusy(true);
    if (files.length === 1) {
      try {
        onOpen(await importPhoto(files[0], sidecarOf(files[0])));
      } catch (e) {
        setErr(msg(e instanceof Error ? e.message : String(e)));
        setBusy(false);
      }
      return;
    }
    const failed: string[] = [];
    setAdded({ done: 0, of: files.length });
    for (let i = 0; i < files.length; i++) {
      try {
        await importPhoto(files[i], sidecarOf(files[i]));
      } catch {
        failed.push(files[i].name);
      }
      setAdded({ done: i + 1, of: files.length });
    }
    setBusy(false);
    if (failed.length) setErr(t("Couldn't open: {list}.", { list: failed.join(", ") }));
  };

  return (
    <div className="mx-auto max-w-[1200px] px-2 pt-3 sm:px-2">
      <PageHead icon="edit" title={t("Photo Editor")} blurb={t("Edit a photo without changing the original: light, colour, curves, grading, grain, crop. Saved on this device as you go.")} />
      {missing && <p className="mb-4 text-[14px] text-err">{t("That project isn't on this device any more.")}</p>}
      <AnimatePresence>
        {pendingName && (
          <m.p initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="mb-4 rounded-xl border border-rule bg-tint px-4 py-3 text-[14.5px] font-semibold">
            {t("Choose a photo to try “{name}” on.", { name: pendingName })}
          </m.p>
        )}
      </AnimatePresence>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          open(e.dataTransfer.files);
        }}
        className={`plate flex flex-col items-center justify-center px-6 py-14 text-center pointer-coarse:py-10 ${over ? "over" : ""}`}
      >
        <p className="text-[17px] font-bold pointer-coarse:hidden">{t("Drop photos here")}</p>
        <p className="mt-1 text-[14px] text-ink-2">{t("RAW (Fujifilm, Canon, Nikon, Sony and more), JPEG, PNG, WebP, HEIC or TIFF. It stays on this device.")}</p>
        <button type="button" className="btn mt-5 px-5" onClick={() => input.current?.click()} disabled={busy}>
          {busy ? (added ? t("Adding {done} of {of}…", added) : t("Opening…")) : t("Choose photos")}
        </button>
        <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" onChange={(e) => (open(e.target.files), (e.target.value = ""))} />
        {err && <p className="mt-3 text-[14px] text-err">{err}</p>}
        {added && !busy && <p className="mt-3 text-[14px] font-semibold text-ok" role="status">{t("Added {n} photos. Edit one, then copy its settings to the others from My Library.", { n: added.of })}</p>}
        <p className="mt-4 text-[12.5px] text-ink-3">{t("Choose several to edit them as a batch. The first RAW file loads the RAW engine (about 1.5 MB), once.")}</p>
        <p className="mt-1 text-[12.5px] text-ink-3">{t("Coming from Lightroom? Choose the .xmp sidecars with the RAW files and their edits come along.")}</p>
      </div>

      {projects && projects.length > 0 && (
        <section className="mt-10" aria-labelledby="recent">
          <h2 id="recent" className="wide text-xl">
            {t("Your photos")}
          </h2>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {projects.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => onOpen(p)} className="group block w-full text-left">
                  <span className="block aspect-[4/3] overflow-hidden rounded-[12px] bg-well">
                    <img src={p.thumb} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                  </span>
                  <span className="mt-1.5 block truncate text-[14px] font-semibold">{p.name}</span>
                  <span className="num block text-[12.5px] text-ink-3">{dateFmt(locale).format(p.updatedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-14 max-w-[72ch]" aria-labelledby="faq">
        <h2 id="faq" className="wide text-xl">
          {t("Questions")}
        </h2>
        <div className="mt-3 divide-y divide-[var(--line)] border-y border-rule">
          {EDITOR_FAQ[locale].map(([q, a]) => (
            <details key={q} className="group py-1">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-[15px] font-semibold marker:hidden [&::-webkit-details-marker]:hidden">
                <h3 className="m-0 text-[15px] font-semibold">{q}</h3>
                <span className="text-ink-3 transition-transform group-open:rotate-90" aria-hidden>
                  ›
                </span>
              </summary>
              <p className="m-0 pb-3 text-[14.5px] text-ink-2">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
