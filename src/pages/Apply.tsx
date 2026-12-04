import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatePresence, m } from "motion/react";
import { STRIP_URL } from "../config";
import { parseCube } from "../engine/lut";
import { applyToPhoto, maxSide } from "../lib/applyClient";
import { withLut } from "../lib/chartImage";
import { decodePreview } from "../lib/decode";
import { canShareFile, isIOS, shareFiles, today, zipFiles } from "../lib/exportLut";
import { download, safeFilename, useLuts } from "../lib/store";
import { BeforeAfter } from "../components/BeforeAfter";
import { PageHead } from "../components/PageHead";
import { Strength } from "../components/Strength";
import { useT, useTn } from "../i18n";
import { Link } from "../i18n/link";

type Lut = { key: string; name: string; lut: Float32Array; n: number; thumb?: string };
type Photo = {
  id: string;
  file: File;
  thumb?: string;
  status: "waiting" | "working" | "done" | "error";
  out?: Blob;
  outName?: string;
  error?: string;
};

const spring = { type: "spring", stiffness: 420, damping: 34 } as const;
const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,.jpg,.jpeg,.png,.webp";

async function thumbOf(file: File): Promise<string | undefined> {
  try {
    const img = await decodePreview(file, 160);
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    c.getContext("2d")!.putImageData(img, 0, 0);
    return c.toDataURL("image/jpeg", 0.8);
  } catch {
    return undefined;
  }
}

export default function Apply() {
  const t = useT();
  const tn = useTn();
  const luts = useLuts();
  const [params] = useSearchParams();
  const [own, setOwn] = useState<Lut | null>(null);
  const [pick, setPick] = useState<string>(() => params.get("lut") ?? "");
  const [strength, setStrength] = useState(1);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImageData | null>(null);
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [over, setOver] = useState(false);
  const cubeInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const k = useDeferredValue(strength);

  // the chosen LUT, from My LUTs or from a .cube file
  const lut: Lut | null = useMemo(() => {
    if (pick === "own") return own;
    const s = luts?.find((l) => l.id === pick) ?? luts?.[0];
    if (!s) return own;
    const p = parseCube(s.cube);
    return { key: s.id, name: s.name, lut: p.lut, n: p.n, thumb: s.thumb };
  }, [pick, own, luts]);

  // preview of the focused photo
  const focused = photos.find((p) => p.id === focus) ?? photos[0];
  useEffect(() => {
    let live = true;
    setPreview(null);
    if (focused) decodePreview(focused.file, 1200).then((img) => live && setPreview(img), () => {});
    return () => {
      live = false;
    };
  }, [focused?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const after = useMemo(() => (preview && lut ? withLut(preview, lut.lut, lut.n, k) : null), [preview, lut, k]);

  const addPhotos = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name));
    if (!list.length) {
      setMsg({ text: t("Those aren't photos this page can open. Use JPEG, PNG, WebP or HEIC."), bad: true });
      return;
    }
    setMsg(null);
    const fresh: Photo[] = list.map((file) => ({ id: crypto.randomUUID(), file, status: "waiting" }));
    setPhotos((xs) => [...xs, ...fresh]);
    for (const p of fresh) {
      const thumb = await thumbOf(p.file);
      setPhotos((xs) => xs.map((x) => (x.id === p.id ? { ...x, thumb } : x)));
    }
  };

  const loadCube = async (f: File) => {
    try {
      const p = parseCube(await f.text());
      setOwn({ key: "own", name: f.name.replace(/\.cube$/i, ""), lut: p.lut, n: p.n });
      setPick("own");
      setMsg(null);
    } catch {
      setMsg({ text: t("Couldn't read that file as a .cube LUT."), bad: true });
    }
  };

  const patch = (id: string, p: Partial<Photo>) => setPhotos((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const run = async () => {
    if (!lut) return;
    setRunning(true);
    setMsg(null);
    const suffix = strength < 0.995 ? `${lut.name} ${Math.round(strength * 100)}%` : lut.name;
    for (const p of photos) {
      if (p.status === "done") continue;
      patch(p.id, { status: "working", error: undefined });
      try {
        const img = await decodePreview(p.file, maxSide());
        const out = await applyToPhoto({ rgba: img.data, width: img.width, height: img.height, lut: lut.lut, n: lut.n, strength });
        const base = p.file.name.replace(/\.[^.]+$/, "");
        patch(p.id, { status: "done", out, outName: safeFilename(`${base} (${suffix})`) + ".jpg" });
      } catch (e) {
        patch(p.id, { status: "error", error: e instanceof Error && e.message !== "decode failed" ? e.message : t("Couldn't open this photo.") });
      }
    }
    setRunning(false);
  };

  // changing the LUT or the strength makes finished photos stale
  useEffect(() => {
    setPhotos((xs) => (xs.some((x) => x.status !== "waiting") ? xs.map((x) => ({ ...x, status: "waiting", out: undefined })) : xs));
  }, [lut?.key, strength]);

  const done = photos.filter((p) => p.status === "done" && p.out);
  const working = photos.filter((p) => p.status === "working" || p.status === "done").length;
  const canSave = isIOS() && done.length > 0 && canShareFile(new File([done[0].out!], done[0].outName!, { type: "image/jpeg" }));

  const downloadAll = async () => {
    const files = await Promise.all(done.map(async (p) => ({ filename: p.outName!, data: new Uint8Array(await p.out!.arrayBuffer()) })));
    download(zipFiles(files, 0), `RAWDaddy ${safeFilename(lut?.name ?? "photos")} ${today()}.zip`);
  };

  return (
    <div>
      <PageHead
        icon="apply"
        title={t("Apply a LUT")}
        blurb={t("Put one of your LUTs on a batch of photos and get JPEGs back. The photos stay on this device.")}
      />

      <div className="grid items-start gap-10 lg:grid-cols-[340px_1fr] lg:grid-rows-[auto_1fr] lg:gap-x-12 lg:gap-y-8">
        {/* step 1 */}
        <section aria-labelledby="pick-lut">
          <h2 id="pick-lut" className="wide text-xl">
            <span className="num text-ink-3">1</span>&ensp;{t("Choose a LUT")}
          </h2>
          {luts && luts.length > 0 ? (
            <>
              <label htmlFor="lut" className="sr-only">{t("LUT")}</label>
              <select
                id="lut"
                value={pick === "own" ? "own" : (lut?.key ?? "")}
                onChange={(e) => setPick(e.target.value)}
                className="mt-4 w-full rounded-xl border border-rule bg-well px-3 py-2.5 text-[15px]"
              >
                <optgroup label={t("My LUTs")}>
                  {luts.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </optgroup>
                {own && (
                  <optgroup label={t("From a file")}>
                    <option value="own">{own.name}</option>
                  </optgroup>
                )}
              </select>
            </>
          ) : (
            luts && !own && (
              <p className="mt-3 text-[14.5px] text-ink-2">
                {tn("No saved LUTs yet. Make one in {studio}, or open a .cube file.", {
                  studio: <Link to="lut" className="font-semibold text-ink underline underline-offset-2">{t("LUT Studio")}</Link>,
                })}
              </p>
            )
          )}
          {lut && (
            <div className="card mt-3 flex items-center gap-3 p-3">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-[10px] bg-well">
                {lut.thumb && <img src={lut.thumb} alt="" className="h-full w-full object-cover" />}
              </div>
              <div className="min-w-0">
                <p className="truncate font-bold">{lut.name}</p>
                <p className="text-[13px] text-ink-3">{t("{n}-point", { n: lut.n })}</p>
              </div>
            </div>
          )}
          <button type="button" onClick={() => cubeInput.current?.click()} className="btn ghost sm mt-3">
            {t("Open a .cube file")}
          </button>
          <input
            ref={cubeInput}
            type="file"
            accept=".cube"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) loadCube(f);
            }}
          />
          {lut && (
            <fieldset className="mt-6" disabled={running}>
              <Strength id="apply-strength" value={strength} onChange={setStrength} />
            </fieldset>
          )}

        </section>

        {/* step 2 */}
        <section aria-labelledby="add-photos" className="lg:row-span-2">
          <h2 id="add-photos" className="wide text-xl">
            <span className="num text-ink-3">2</span>&ensp;{t("Add photos")}
          </h2>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              if (e.dataTransfer.files.length) addPhotos(e.dataTransfer.files);
            }}
            className={`plate mt-4 flex flex-col items-center justify-center px-6 text-center ${photos.length ? "py-6" : "py-12 pointer-coarse:py-8"} ${over ? "over" : ""}`}
          >
            {!photos.length && <p className="text-[17px] font-bold pointer-coarse:hidden">{t("Drop photos here")}</p>}
            <p className="mt-1 text-[14px] text-ink-2">{t("JPEG, PNG, WebP or HEIC. As many as you like.")}</p>
            <button type="button" onClick={() => photoInput.current?.click()} className={`btn ${photos.length ? "ghost sm" : ""} mt-4`} disabled={running}>
              {photos.length ? t("Add more photos") : t("Choose photos")}
            </button>
            <input
              ref={photoInput}
              type="file"
              accept={ACCEPT}
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) addPhotos(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
          {msg && <p role="status" className={`mt-3 text-[14px] ${msg.bad ? "text-err" : "text-ok"}`}>{msg.text}</p>}

          {photos.length > 0 && (
            <>
              {/* before / after */}
              <div className="mt-6">
                {preview && after ? (
                  <div className="mx-auto" style={{ maxWidth: `calc(58vh * ${preview.width / preview.height})` }}>
                    <BeforeAfter before={preview} after={after} className="rounded-xl" label={t("Compare original and LUT")} />
                  </div>
                ) : (
                  <div className="shimmer aspect-[3/2] rounded-xl bg-well" aria-hidden />
                )}
                <p className="mt-2 text-[13px] text-ink-3">
                  {lut ? t("Drag the line to compare. Tap a photo below to preview it.") : t("Choose a LUT to see it on your photo.")}
                </p>
              </div>

              <ul className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
                <AnimatePresence initial={false}>
                  {photos.map((p) => (
                    <m.li
                      key={p.id}
                      layout
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9 }}
                      transition={spring}
                      className="relative"
                    >
                      <button
                        type="button"
                        onClick={() => setFocus(p.id)}
                        aria-label={t("Preview {name}", { name: p.file.name })}
                        aria-pressed={focused?.id === p.id}
                        className={`relative block aspect-square w-full overflow-hidden rounded-[10px] bg-well ${focused?.id === p.id ? "ring-2 ring-[var(--accent-edge)] ring-offset-2 ring-offset-[var(--bg)]" : ""}`}
                      >
                        {p.thumb && <img src={p.thumb} alt="" className="h-full w-full object-cover" />}
                        {p.status === "working" && <span className="shimmer absolute inset-0" aria-hidden />}
                        {p.status === "done" && (
                          <span className="absolute bottom-1 right-1 grid h-5 w-5 place-items-center rounded-full bg-action text-[11px] font-bold text-action-ink" aria-hidden>
                            ✓
                          </span>
                        )}
                        {p.status === "error" && (
                          <span className="absolute inset-x-0 bottom-0 bg-err/90 px-1 py-0.5 text-[11px] font-semibold text-white">{t("Failed")}</span>
                        )}
                      </button>
                      {!running && (
                        <button
                          type="button"
                          onClick={() => setPhotos((xs) => xs.filter((x) => x.id !== p.id))}
                          aria-label={t("Remove {name}", { name: p.file.name })}
                          className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full border border-rule bg-panel text-[11px] text-ink-3 shadow-[var(--shadow-sm)] hover:text-ink"
                        >
                          ✕
                        </button>
                      )}
                    </m.li>
                  ))}
                </AnimatePresence>
              </ul>
              {photos.some((p) => p.error) && (
                <ul className="mt-3 space-y-1 text-[13.5px] text-err">
                  {photos.filter((p) => p.error).map((p) => (
                    <li key={p.id}>{p.file.name}: {p.error}</li>
                  ))}
                </ul>
              )}

              {/* step 3 */}
              <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-rule pt-6">
                {done.length < photos.length ? (
                  <button type="button" className="btn px-6 py-3 text-[15px]" disabled={!lut || running} onClick={run}>
                    {running
                      ? t("Working on {i} of {n}…", { i: Math.min(working, photos.length), n: photos.length })
                      : photos.length === 1
                        ? t("Apply to 1 photo")
                        : t("Apply to {n} photos", { n: photos.length })}
                  </button>
                ) : (
                  <>
                    {done.length > 1 && (
                      <button type="button" className="btn" onClick={downloadAll}>
                        {t("Download all (.zip)")}
                      </button>
                    )}
                    {canSave && (
                      <button
                        type="button"
                        className={done.length > 1 ? "btn ghost" : "btn"}
                        onClick={async () => {
                          try {
                            await shareFiles(done.map((p) => new File([p.out!], p.outName!, { type: "image/jpeg" })));
                          } catch {
                            setMsg({ text: t("Couldn't open the share sheet. Use Download instead."), bad: true });
                          }
                        }}
                      >
                        {t("Save to Photos")}
                      </button>
                    )}
                    {done.length === 1 && (
                      <button type="button" className={canSave ? "btn ghost" : "btn"} onClick={() => download(done[0].out!, done[0].outName!)}>
                        {t("Download JPEG")}
                      </button>
                    )}
                    <button type="button" className="btn ghost" onClick={() => setPhotos([])}>
                      {t("Start over")}
                    </button>
                  </>
                )}
                {!lut && <span className="text-[14px] text-ink-3">{t("Choose a LUT first.")}</span>}
              </div>
              {running && (
                <div className="mt-3 h-1 max-w-sm overflow-hidden rounded-full bg-well" aria-hidden>
                  <m.div className="h-full rounded-full bg-action" initial={false} animate={{ width: `${(working / photos.length) * 100}%` }} transition={spring} />
                </div>
              )}
              {done.length > 1 && done.length === photos.length && (
                <ul className="mt-4 divide-y divide-rule border-y border-rule text-[14px]">
                  {done.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                      <span className="min-w-0 truncate">{p.outName}</span>
                      <button type="button" className="min-h-9 shrink-0 font-semibold text-link hover:underline" onClick={() => download(p.out!, p.outName!)}>
                        {t("Download")}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

          <ul className="space-y-2.5 lg:col-start-1 lg:row-start-2 lg:-mt-2 text-[14px] leading-snug text-ink-2">
          <li>{t("You get full-size JPEGs at 92% quality, in sRGB. Your originals aren't changed.")}</li>
          <li>
            {tn("The new files carry no metadata: no location, no camera details, no capture date. Already clean for posting, like {app} would leave them.", {
              app: <a href={STRIP_URL} target="_blank" rel="noopener" className="font-semibold text-ink underline underline-offset-2">StripDaddy</a>,
            })}
          </li>
          <li>{t("For raw files, use the Lightroom profile instead: it keeps everything editable.")}</li>
        </ul>
      </div>
    </div>
  );
}
