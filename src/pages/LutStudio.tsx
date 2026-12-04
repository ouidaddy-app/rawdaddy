import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { STRIP_URL } from "../config";
import { SIZE, retitle } from "../engine/lut";
import { chartThumb } from "../lib/chartImage";
import { decodeImage } from "../lib/decode";
import { makeLut } from "../lib/lutClient";
import { download, saveLut, useSettings } from "../lib/store";
import { canShareFile, isIOS, shareFiles, today, zipLuts } from "../lib/exportLut";
import { ChartCanvas } from "../components/ChartCanvas";
import { LutActions } from "../components/LutActions";
import { PageHead } from "../components/PageHead";
import { useMsg, useT, useTn } from "../i18n";
import { Link } from "../i18n/link";

type Item = {
  id: string;
  name: string;
  fileName: string;
  status: "reading" | "done" | "error";
  thumb?: string;
  cube?: string;
  lut?: Float32Array;
  size?: number;
  warnings: string[];
  notes: string[];
  error?: string;
  saved?: boolean;
  strength: number;
};

const ACCEPT = "image/*,.tif,.tiff,.heic,.heif";
const btnPrimary = "btn";
const btnSecondary = "btn ghost";
const spring = { type: "spring", stiffness: 420, damping: 34 } as const;

/** On iPhone a downloaded PNG lands in Files; the share sheet's Save Image puts it in Photos. */
function useChartForPhotos() {
  const [file, setFile] = useState<File | null>(null);
  useEffect(() => {
    if (!isIOS()) return;
    let live = true;
    fetch("/chart/preset-chart.png")
      .then((r) => r.blob())
      .then((b) => {
        const f = new File([b], "RAWDaddy chart.png", { type: "image/png" });
        if (live && canShareFile(f)) setFile(f);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return file;
}

export default function LutStudio() {
  const t = useT();
  const tn = useTn();
  const [settings] = useSettings();
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [zipping, setZipping] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const chart = useMemo(() => chartThumb(), []);
  const photosFile = useChartForPhotos();

  const patch = (id: string, p: Partial<Item>) =>
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      const fresh: Item[] = list.map((f) => ({
        id: crypto.randomUUID(),
        name: f.name.replace(/\.[^.]+$/, ""),
        fileName: f.name,
        status: "reading",
        warnings: [],
        notes: [],
        strength: 1,
      }));
      setItems((xs) => [...fresh, ...xs]);
      // one at a time keeps memory in check on phones
      for (let i = 0; i < list.length; i++) {
        const item = fresh[i];
        try {
          const img = await decodeImage(list[i]);
          patch(item.id, { thumb: img.thumb });
          const res = await makeLut({ rgba: img.rgba, width: img.width, height: img.height, size: settings.cubeSize, title: item.name });
          const notes = [...(img.convertedFrom ? [`Converted from ${img.convertedFrom} to sRGB.`] : []), ...res.notes];
          patch(item.id, { status: "done", cube: res.cube, lut: res.lut, size: res.size, warnings: res.warnings, notes });
          if (settings.autoSave) {
            await saveLut({
              id: item.id, name: item.name, createdAt: Date.now(), size: res.size, cube: res.cube,
              thumb: img.thumb, warnings: res.warnings, notes, source: item.fileName,
            });
            patch(item.id, { saved: true });
          }
        } catch (e) {
          patch(item.id, { status: "error", error: e instanceof Error ? e.message : String(e) });
        }
      }
    },
    [settings.cubeSize, settings.autoSave],
  );

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };

  const save = async (it: Item) => {
    if (!it.cube || !it.size || !it.thumb) return;
    await saveLut({
      id: it.id, name: it.name, createdAt: Date.now(), size: it.size, cube: retitle(it.cube, it.name),
      thumb: it.thumb, warnings: it.warnings, notes: it.notes, source: it.fileName,
    });
    patch(it.id, { saved: true });
  };

  const done = items.filter((i) => i.status === "done" && i.cube);
  const reading = items.filter((i) => i.status === "reading").length;
  const busy = reading > 0;
  const downloadAll = async () => {
    setZipping(true);
    try {
      const zip = await zipLuts(done.map((i) => ({ cube: i.cube!, name: i.name, strength: i.strength, lut: i.lut, n: i.size })));
      download(zip, `RAWDaddy LUTs ${today()}.zip`);
    } finally {
      setZipping(false);
    }
  };

  return (
    <div>
      <PageHead
        icon="lut"
        title={t("LUT Studio")}
        blurb={t("Bake a phone preset into a LUT and a Lightroom profile, even one you can't export or from an app that no longer exists.")}
      />

      <div className="grid gap-10 lg:grid-cols-[340px_1fr] lg:gap-12">
        {/* step 1 */}
        <section aria-labelledby="get-chart">
          <h2 id="get-chart" className="wide text-xl">
            <span className="num text-ink-3">1</span>&ensp;{t("Get the chart")}
          </h2>
          <p className="mt-2 text-[14.5px] leading-snug text-ink-2">
            {t("Open it in your phone app, apply the preset, export it.")}
          </p>
          <div className="mt-4 max-w-[240px] overflow-hidden rounded-[10px] shadow-[0_0_0_1px_var(--rule)] sm:max-w-xs lg:max-w-none">
            <ChartCanvas img={chart} />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {photosFile ? (
              <>
                <button
                  type="button"
                  className={btnPrimary}
                  onClick={async () => {
                    setShareMsg(null);
                    try {
                      if (await shareFiles([photosFile])) setShareMsg(t("If you chose Save Image, the chart is in Photos."));
                    } catch {
                      setShareMsg(t("Couldn't open the share sheet. Use Save to Files instead."));
                    }
                  }}
                >
                  {t("Save to Photos")}
                </button>
                <a href="/chart/preset-chart.png" download="RAWDaddy chart.png" className={btnSecondary}>
                  {t("Save to Files")}
                </a>
              </>
            ) : (
              <>
                <a href="/chart/preset-chart.png" download="RAWDaddy chart.png" className={btnPrimary}>
                  {t("Save chart (PNG)")}
                </a>
                <a href="/chart/preset-chart.jpg" download="RAWDaddy chart.jpg" className={btnSecondary}>
                  {t("Save as JPEG")}
                </a>
              </>
            )}
          </div>
          <p className="mt-2 text-[13px] text-ink-3" aria-live="polite">
            {shareMsg ??
              (photosFile
                ? t("Save to Photos opens the share sheet: choose Save Image.")
                : t("{size}×{size} px, sRGB. Use the JPEG only if your app won't open PNG.", { size: SIZE }))}
          </p>

          <h3 className="mt-8 text-[15px] font-bold">{t("For an accurate LUT")}</h3>
          <ul className="mt-3 space-y-2.5 text-[14.5px] leading-snug text-ink-2">
            <li>{t("Apply the preset at full strength, with no other edits.")}</li>
            <li>
              {t("Export at full size and don't crop into the colour patches. A frame the app adds, or a slight crop into the grey border, is fine: RAWDaddy finds the chart.")}
            </li>
            <li>
              {t("Bring the export back as the original file, by AirDrop, Files or a cable. Messaging apps shrink and recompress it. If your phone's photo picker offers a size, choose Actual Size.")}
            </li>
            <li>{t("A LUT holds colour only. Grain, vignettes and sharpening don't carry over.")}</li>
          </ul>
          <p className="mt-6 text-[14px] leading-snug text-ink-2">
            {tn("Posting the edited photos? Strip their location and camera details first with {app}.", {
              app: (
                <a href={STRIP_URL} target="_blank" rel="noopener" className="font-semibold text-ink underline underline-offset-2">
                  StripDaddy
                </a>
              ),
            })}
          </p>
        </section>

        {/* step 2 */}
        <section aria-labelledby="drop">
          <h2 id="drop" className="wide text-xl">
            <span className="num text-ink-3">2</span>&ensp;
            <span className="pointer-coarse:hidden">{t("Drop your edited charts")}</span>
            <span className="hidden pointer-coarse:inline">{t("Add your edited charts")}</span>
          </h2>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
            className={`plate mt-4 flex flex-col items-center justify-center px-6 text-center ${items.length ? "py-6" : "py-12 pointer-coarse:py-8"} ${over ? "over" : ""}`}
          >
            <p className="text-[17px] font-bold pointer-coarse:hidden">{t("Drop exported charts here")}</p>
            <p className="mt-1 text-[14px] text-ink-2">
              <span className="pointer-coarse:hidden">{t("JPEG, PNG, WebP or TIFF. Several at once is fine.")}</span>
              <span className="hidden pointer-coarse:inline">{t("Pick them from Photos or Files. Several at once is fine.")}</span>
            </p>
            <button type="button" onClick={() => input.current?.click()} className={`${btnPrimary} mt-5 px-5`}>
              {t("Choose files")}
            </button>
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <p className="mt-4 text-[12.5px] text-ink-3">
              {t("Each export becomes a {n}-point LUT.", { n: settings.cubeSize })}{" "}
              <Link to="settings" className="underline hover:text-ink-2">
                {t("Change size")}
              </Link>
            </p>
          </div>

          {items.length > 0 && (
            <>
              <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-40 flex-1">
                  <p className="text-[14px] text-ink-2" aria-live="polite">
                    {busy
                      ? t("Reading {i} of {n}…", { i: items.length - reading + 1, n: items.length })
                      : done.length === 1
                        ? t("1 LUT ready")
                        : t("{n} LUTs ready", { n: done.length })}
                  </p>
                  {busy && items.length > 1 && (
                    <div className="mt-1.5 h-1 max-w-56 overflow-hidden rounded-full bg-well" aria-hidden>
                      <m.div
                        className="h-full rounded-full bg-action"
                        initial={false}
                        animate={{ width: `${((items.length - reading) / items.length) * 100}%` }}
                        transition={spring}
                      />
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  {done.length > 1 && (
                    <button type="button" onClick={downloadAll} disabled={busy || zipping} className={`${btnSecondary} sm`}>
                      {zipping ? t("Making…") : t("Download all (.zip)")}
                    </button>
                  )}
                  <button type="button" onClick={() => setItems([])} disabled={busy} className={`${btnSecondary} sm`}>
                    {t("Clear list")}
                  </button>
                </div>
              </div>
              {done.length > 1 && (
                <p className="mt-1 text-[12.5px] text-ink-3">{t("The zip holds each LUT as a .cube and a Lightroom profile.")}</p>
              )}
              <ul className="mt-4 space-y-4">
                <AnimatePresence initial={false}>
                  {items.map((it) => (
                    <ResultCard
                      key={it.id}
                      it={it}
                      onChange={(p) => patch(it.id, p)}
                      onSave={() => save(it)}
                      onRemove={() => setItems((xs) => xs.filter((x) => x.id !== it.id))}
                    />
                  ))}
                </AnimatePresence>
              </ul>
            </>
          )}

          <details className="group mt-10 rounded-xl border border-rule">
            <summary className="cursor-pointer list-none px-5 py-4 text-[15px] font-bold marker:hidden">
              <span className="mr-2 inline-block text-ink-3 transition-transform group-open:rotate-90">›</span>
              {t("Using your LUT")}
            </summary>
            <div className="space-y-3 px-5 pb-5 text-[14.5px] leading-relaxed text-ink-2">
              <p>
                <strong className="text-ink">{t("Lightroom Classic:")}</strong>{" "}
                {t("download the Lightroom profile (.xmp). In Develop, open the Profile Browser, click + and choose Import Profiles. It appears under RAWDaddy, with its own Amount slider.")}
              </p>
              <p>
                <strong className="text-ink">{t("Lightroom (mobile and desktop):")}</strong>{" "}
                {t("import the .xmp file like a photo, from the + menu. It lands in Profiles, under RAWDaddy.")}
              </p>
              <p>
                <strong className="text-ink">{t("Photoshop:")}</strong>{" "}
                {t("add a Color Lookup adjustment layer and load the .cube as a 3D LUT. Camera Raw takes the .xmp profile too.")}
              </p>
              <p>
                <strong className="text-ink">{t("Video editors")}</strong>{" "}
                {t("(Resolve, Premiere, Final Cut): import the .cube as a LUT. Some apps want .3dl or a HALD image: they're under Other formats.")}
              </p>
              <p>
                {tn("Want it on many photos at once? {link} takes your saved LUTs.", {
                  link: (
                    <Link to="apply" className="font-semibold text-ink underline underline-offset-2">
                      {t("Apply a LUT")}
                    </Link>
                  ),
                })}
              </p>
            </div>
          </details>
        </section>
      </div>
    </div>
  );
}

function ResultCard({
  it,
  onChange,
  onSave,
  onRemove,
}: {
  it: Item;
  onChange: (p: Partial<Item>) => void;
  onSave: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const msg = useMsg();
  const status =
    it.status === "reading"
      ? { text: t("Reading…"), cls: "text-ink-3" }
      : it.status === "error"
        ? { text: t("Couldn't read it"), cls: "text-err" }
        : it.warnings.length
          ? { text: t("Ready, with warnings"), cls: "text-warn" }
          : { text: t("Ready"), cls: "text-ok" };

  return (
    <m.li
      layout
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
      transition={spring}
      className="card p-4"
    >
      <div className="flex gap-4">
        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-[10px] bg-well">
          {it.thumb && <img src={it.thumb} alt="" className="h-full w-full object-cover" />}
          {it.status === "reading" && <span className="shimmer absolute inset-0" aria-hidden />}
        </div>
        <div className="min-w-0 flex-1">
          <label className="sr-only" htmlFor={`n-${it.id}`}>
            {t("LUT name")}
          </label>
          <input
            id={`n-${it.id}`}
            value={it.name}
            onChange={(e) => onChange({ name: e.target.value, saved: it.saved ? false : it.saved })}
            title={t("Rename")}
            className="w-full rounded-[10px] border border-transparent bg-transparent px-1 py-0.5 text-[17px] font-bold hover:border-rule focus:border-rule focus:bg-well focus:outline-none"
          />
          <p className={`mt-0.5 px-1 text-[13.5px] font-semibold ${status.cls}`}>
            {status.text}
            {it.status === "done" && (
              <span className="font-normal text-ink-3">
                {" "}· {t("{n}-point", { n: it.size ?? 0 })} ·{" "}
                {it.saved ? (
                  t("Saved to My LUTs")
                ) : (
                  <button type="button" onClick={onSave} className="font-semibold text-link underline-offset-2 hover:underline">
                    {t("Save to My LUTs")}
                  </button>
                )}
              </span>
            )}
          </p>
          <p className="truncate px-1 text-[12.5px] text-ink-3">{it.fileName}</p>
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label={t("Remove {name}", { name: it.name })}
          className="h-9 w-9 shrink-0 rounded-[10px] text-ink-3 hover:bg-well hover:text-ink"
        >
          ✕
        </button>
      </div>

      {it.error && <p className="mt-3 text-[14px] leading-snug text-err">{msg(it.error)}</p>}
      {(it.warnings.length > 0 || it.notes.length > 0) && (
        <ul className="mt-3 space-y-1.5 text-[14px] leading-snug">
          {it.warnings.map((w) => (
            <li key={w} className="flex gap-2 text-ink">
              <span className="mt-[5px] h-2 w-2 shrink-0 rounded-full bg-warn" aria-hidden />
              {msg(w)}
            </li>
          ))}
          {it.notes.map((n) => (
            <li key={n} className="flex gap-2 text-ink-2">
              <span className="mt-[5px] h-2 w-2 shrink-0 rounded-full border border-ink-3" aria-hidden />
              {msg(n)}
            </li>
          ))}
        </ul>
      )}

      {it.status === "done" && it.cube && (
        <LutActions
          id={it.id}
          source={{ cube: it.cube, name: it.name, strength: it.strength, lut: it.lut, n: it.size }}
          onStrength={(strength) => onChange({ strength })}
          savedId={it.saved ? it.id : undefined}
        />
      )}
    </m.li>
  );
}
