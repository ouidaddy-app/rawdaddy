import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { applyLut, blendLut, writeCube } from "../engine/lut";
import { photoCanvas } from "../lib/decode";
import { saveLut } from "../lib/store";
import { download, safeFilename } from "../lib/store";
import { bakeStyle, fitStyle } from "../style/styleClient";
import type { Method } from "../style/transfer";
import { BeforeAfter } from "../components/BeforeAfter";
import { Icon } from "../components/icons";
import { PageHead } from "../components/PageHead";
import { Slider } from "../editor/Slider";
import { useMsg, useT } from "../i18n";
import { Link, useGo } from "../i18n/link";
import { lutSwatch } from "./Lab";
import { RAW_ACCEPT } from "../raw/raw";

type Pic = { id: string; name: string; small: ImageData; preview: ImageData; thumb: string; ratio: number };
const FIT_SIDE = 640;
const PREVIEW_SIDE = 1100;

async function loadPic(f: File): Promise<Pic> {
  const big = await photoCanvas(f, PREVIEW_SIDE);
  const ctx = big.canvas.getContext("2d")!;
  const preview = ctx.getImageData(0, 0, big.width, big.height);
  const s = Math.min(1, FIT_SIDE / Math.max(big.width, big.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(big.width * s));
  c.height = Math.max(1, Math.round(big.height * s));
  const x = c.getContext("2d")!;
  x.imageSmoothingQuality = "high";
  x.drawImage(big.canvas, 0, 0, c.width, c.height);
  const small = x.getImageData(0, 0, c.width, c.height);
  const t = document.createElement("canvas");
  t.width = Math.round(c.width / 3);
  t.height = Math.round(c.height / 3);
  t.getContext("2d")!.drawImage(c, 0, 0, t.width, t.height);
  return { id: crypto.randomUUID(), name: f.name.replace(/\.[^.]+$/, ""), small, preview, thumb: t.toDataURL("image/jpeg", 0.8), ratio: big.fullWidth / big.fullHeight };
}

/** Same pixels, same size: the pair is scaled to one shared size so pixel i matches pixel i. */
function sameSize(a: ImageData, b: ImageData): [ImageData, ImageData] {
  const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height);
  const fit = (d: ImageData) => {
    const c = document.createElement("canvas");
    c.width = d.width;
    c.height = d.height;
    c.getContext("2d")!.putImageData(d, 0, 0);
    const o = document.createElement("canvas");
    o.width = w;
    o.height = h;
    const x = o.getContext("2d")!;
    x.imageSmoothingQuality = "high";
    x.drawImage(c, 0, 0, w, h);
    return x.getImageData(0, 0, w, h);
  };
  return [fit(a), fit(b)];
}

export default function Style() {
  const t = useT();
  const msg = useMsg();
  const go = useGo();
  const [mode, setMode] = useState<"reference" | "pair">("reference");
  const [method, setMethod] = useState<Exclude<Method, "pair">>("palette");
  const [refs, setRefs] = useState<Pic[]>([]);
  const [mine, setMine] = useState<Pic[]>([]);
  const [orig, setOrig] = useState<Pic | null>(null);
  const [edited, setEdited] = useState<Pic | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fitted, setFitted] = useState(false);
  const [base, setBase] = useState<Float32Array | null>(null);
  const [tone, setTone] = useState(70);
  const [strength, setStrength] = useState(100);
  const [show, setShow] = useState(0);
  const [name, setName] = useState("");
  const [savedId, setSavedId] = useState<string | null>(null);

  const reset = () => {
    setFitted(false);
    setBase(null);
    setSavedId(null);
  };
  const add = async (files: FileList | null, into: "refs" | "mine" | "orig" | "edited") => {
    if (!files?.length) return;
    setErr(null);
    setBusy(t("Opening…"));
    try {
      const pics = await Promise.all(Array.from(files).slice(0, 6).map(loadPic));
      if (into === "refs") setRefs((x) => [...x, ...pics].slice(0, 6));
      if (into === "mine") setMine((x) => [...x, ...pics].slice(0, 6));
      if (into === "orig") setOrig(pics[0]);
      if (into === "edited") setEdited(pics[0]);
      if (into === "refs" && !name) setName(t("Style of {name}", { name: pics[0].name }));
      if (into === "edited" && !name) setName(t("Edit of {name}", { name: pics[0].name }));
      reset();
    } catch (e) {
      setErr(msg(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(null);
    }
  };

  const pairMismatch = mode === "pair" && orig && edited && Math.abs(orig.ratio - edited.ratio) / orig.ratio > 0.03;
  const ready = mode === "reference" ? refs.length > 0 && mine.length > 0 : !!orig && !!edited && !pairMismatch;

  const fit = async () => {
    setErr(null);
    setBusy(mode === "pair" ? t("Matching every colour of the pair…") : t("Studying the colours…"));
    try {
      if (mode === "pair") {
        const [a, b] = sameSize(orig!.small, edited!.small);
        await fitStyle("pair", [b], [a]);
      } else {
        await fitStyle(method, refs.map((r) => r.small), mine.map((r) => r.small));
      }
      setBase(await bakeStyle(mode === "pair" ? 1 : tone / 100, 1, 33));
      setFitted(true);
      setSavedId(null);
    } catch (e) {
      setErr(msg(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(null);
    }
  };

  // a new tone needs a new bake; strength is a blend done here
  useEffect(() => {
    if (!fitted || mode === "pair") return;
    const id = setTimeout(() => bakeStyle(tone / 100, 1, 33).then(setBase), 140);
    return () => clearTimeout(id);
  }, [tone, fitted, mode]);

  const lut = useMemo(() => (base ? (strength >= 100 ? Float64Array.from(base) : blendLut(base, 33, strength / 100)) : null), [base, strength]);
  const previewPic = mode === "pair" ? orig : mine[Math.min(show, mine.length - 1)];
  const after = useMemo(() => {
    if (!lut || !previewPic) return null;
    const px = new Uint8ClampedArray(previewPic.preview.data);
    applyLut(px, lut, 33);
    return new ImageData(px, previewPic.preview.width, previewPic.preview.height);
  }, [lut, previewPic]);

  const cube = () => writeCube(lut!, 33, name || t("Copied style"));
  const save = async () => {
    const id = savedId ?? crypto.randomUUID();
    const c = cube();
    await saveLut({ id, name: name || t("Copied style"), createdAt: Date.now(), size: 33, cube: c, thumb: after ? thumbOf(after) : lutSwatch(c), warnings: [], notes: [], source: mode === "pair" ? "before/after pair" : "reference photos" });
    setSavedId(id);
    return id;
  };

  const Picker = ({ label, hint, pics, into, single }: { label: string; hint: string; pics: Pic[]; into: "refs" | "mine" | "orig" | "edited"; single?: boolean }) => {
    const input = useRef<HTMLInputElement>(null);
    return (
      <div
        className="plate p-4"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          add(e.dataTransfer.files, into);
        }}
      >
        <p className="m-0 text-[15px] font-bold">{label}</p>
        <p className="mt-0.5 text-[13px] text-ink-2">{hint}</p>
        <ul className="mt-3 flex flex-wrap gap-2">
          <AnimatePresence initial={false}>
            {pics.map((p) => (
              <m.li key={p.id} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="relative">
                <img src={p.thumb} alt={p.name} className="h-20 w-auto max-w-[8.5rem] rounded-[10px] object-cover" />
                <button
                  type="button"
                  aria-label={t("Remove {name}", { name: p.name })}
                  onClick={() => {
                    if (into === "refs") setRefs((x) => x.filter((y) => y.id !== p.id));
                    if (into === "mine") setMine((x) => x.filter((y) => y.id !== p.id));
                    if (into === "orig") setOrig(null);
                    if (into === "edited") setEdited(null);
                    reset();
                  }}
                  className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full border border-rule bg-panel text-[11px] text-ink-3 shadow-sm hover:text-ink"
                >
                  ✕
                </button>
              </m.li>
            ))}
          </AnimatePresence>
          {(!single || pics.length === 0) && (
            <li>
              <button type="button" onClick={() => input.current?.click()} className="grid h-20 w-24 place-items-center rounded-[10px] border border-dashed border-rule-strong text-ink-3 hover:border-ink-3 hover:text-ink" aria-label={label}>
                <Icon name="plus" size={22} />
              </button>
            </li>
          )}
        </ul>
        <input ref={input} type="file" accept={"image/*," + RAW_ACCEPT} multiple={!single} className="sr-only" onChange={(e) => (add(e.target.files, into), (e.target.value = ""))} />
      </div>
    );
  };

  return (
    <div>
      <PageHead
        icon="compare"
        section={t("LUT & Colour Lab")}
        title={t("Copy a style")}
        blurb={t("Take the colour and tone of a photo you love and turn it into a LUT you can use on your own photos.")}
      />
      <p className="-mt-2 max-w-[66ch] text-[14px] text-ink-2">
        {t("Worked out on this device with colour science (no AI, no upload): only colour and tone are copied, never the content of the picture, so every pixel stays sharp.")}
      </p>

      <div role="tablist" className="mt-5 inline-grid grid-cols-2 gap-1 rounded-[12px] bg-well p-1 text-[14px] font-semibold">
        {(["reference", "pair"] as const).map((x) => (
          <button key={x} role="tab" type="button" aria-selected={mode === x} onClick={() => (setMode(x), reset(), setName(""), setTone(x === "pair" ? 100 : 70))} className={`rounded-[9px] px-4 py-2 ${mode === x ? "bg-panel shadow-sm" : "text-ink-2"}`}>
            {x === "reference" ? t("From reference photos") : t("From a before and after")}
          </button>
        ))}
      </div>

      <div className="mt-5 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <section className="space-y-4" aria-label={t("Photos")}>
          {mode === "reference" ? (
            <>
              <Picker label={t("1. The look you want")} hint={t("One to six photos with the colour you're after: a film scan, a still, a photo you love.")} pics={refs} into="refs" />
              <Picker label={t("2. Your photos")} hint={t("One to six of the photos you'll use it on, so the LUT fits them. They also show the preview.")} pics={mine} into="mine" />
              <fieldset>
                <legend className="text-[14px] font-bold">{t("Method")}</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      ["palette", t("Palette"), t("Matches the overall colour and contrast. Smooth and safe; the best start.")],
                      ["full", t("Full look"), t("Also matches how each colour bends: faded blacks, split tones, crossed curves. Stronger.")],
                    ] as const
                  ).map(([id, label, sub]) => (
                    <label key={id} className={`card flex cursor-pointer gap-2.5 p-3 ${method === id ? "ring-2 ring-[var(--accent-edge)]" : ""}`}>
                      <input type="radio" name="method" checked={method === id} onChange={() => (setMethod(id), reset())} className="mt-1 accent-[var(--link)]" />
                      <span>
                        <span className="block text-[14px] font-bold">{label}</span>
                        <span className="block text-[12.5px] text-ink-2">{sub}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          ) : (
            <>
              <Picker label={t("1. The original")} hint={t("The photo before it was edited.")} pics={orig ? [orig] : []} into="orig" single />
              <Picker label={t("2. The edited version")} hint={t("The same photo after the edit, from any app, same framing.")} pics={edited ? [edited] : []} into="edited" single />
              {pairMismatch && <p className="text-[14px] text-err">{t("These two aren't the same shape. Use the same photo before and after, without cropping.")}</p>}
              <p className="text-[13px] text-ink-3">{t("Good for copying an edit from an app that can't export presets: RAWDaddy learns what the edit did to every colour.")}</p>
            </>
          )}
          <button type="button" className="btn w-full py-3 text-[15px]" disabled={!ready || !!busy} onClick={fit}>
            {busy ?? (fitted ? t("Copy the style again") : t("Copy the style"))}
          </button>
          {err && <p className="text-[14px] text-err">{err}</p>}
        </section>

        <section aria-label={t("Result")} className="lg:sticky lg:top-20 lg:self-start">
          {fitted && after && previewPic ? (
            <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="card p-4">
              <BeforeAfter before={previewPic.preview} after={after} className="rounded-lg" label={t("Compare your photo before and after")} />
              {mode === "reference" && mine.length > 1 && (
                <div className="mt-2 flex gap-1.5 overflow-x-auto">
                  {mine.map((p, i) => (
                    <button key={p.id} type="button" onClick={() => setShow(i)} aria-pressed={show === i} className={`shrink-0 overflow-hidden rounded-lg ${show === i ? "ring-2 ring-[var(--accent-edge)]" : "opacity-70"}`}>
                      <img src={p.thumb} alt={p.name} className="h-12 w-auto" />
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-3">
                <Slider label={t("Strength")} value={strength} min={0} max={100} neutral={100} onChange={setStrength} format={(v) => `${v}%`} />
                {mode === "reference" && <Slider label={t("Match tones")} value={tone} min={0} max={100} neutral={70} onChange={setTone} format={(v) => `${v}%`} />}
                {mode === "reference" && <p className="text-[12.5px] text-ink-3">{t("Lower Match tones to keep your photo's own brightness and contrast and take only the colour.")}</p>}
              </div>
              <label className="mt-3 block text-[13px] font-semibold text-ink-2">
                {t("Name")}
                <input value={name} onChange={(e) => (setName(e.target.value), setSavedId(null))} className="mt-1 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[15px] font-normal text-ink" />
              </label>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn sm" onClick={save} disabled={!!savedId}>
                  {savedId ? t("Saved to My LUTs") : t("Save to My LUTs")}
                </button>
                <button type="button" className="btn ghost sm" onClick={async () => go("editor", `?lut=${await save()}`)}>
                  {t("Use in the editor")}
                </button>
                <button type="button" className="btn ghost sm" onClick={async () => go("apply", `?lut=${await save()}`)}>
                  {t("Apply to photos")}
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 text-[13px]">
                <button type="button" className="min-h-9 font-semibold text-link hover:underline" onClick={() => download(cube(), `${safeFilename(name || "style")}.cube`)}>
                  {t("Download .cube")}
                </button>
                <button
                  type="button"
                  className="min-h-9 font-semibold text-link hover:underline"
                  onClick={async () => {
                    const { writeLookProfile } = await import("../engine/xmp");
                    download(writeLookProfile(lut!, 33, name || t("Copied style")), `${safeFilename(name || "style")}.xmp`, "application/rdf+xml");
                  }}
                >
                  {t("Lightroom profile")}
                </button>
              </div>
            </m.div>
          ) : (
            <div className="plate grid min-h-72 place-items-center p-6 text-center">
              <div>
                <p className="text-[15.5px] font-bold">{t("Your result shows here")}</p>
                <ul className="mt-3 space-y-1.5 text-left text-[13.5px] text-ink-2">
                  <li>{t("Works best when the references and your photos have similar light and subjects.")}</li>
                  <li>{t("A LUT copies colour and tone only: no grain, blur or vignette.")}</li>
                  <li>{t("Saved styles live in My LUTs, with your other LUTs.")}</li>
                </ul>
                <p className="mt-3 text-[13px]">
                  <Link to="projects" className="font-semibold text-link hover:underline">
                    {t("Open My LUTs")}
                  </Link>
                </p>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function thumbOf(img: ImageData) {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  c.getContext("2d")!.putImageData(img, 0, 0);
  const s = 160 / Math.max(img.width, img.height);
  const o = document.createElement("canvas");
  o.width = Math.round(img.width * s);
  o.height = Math.round(img.height * s);
  o.getContext("2d")!.drawImage(c, 0, 0, o.width, o.height);
  return o.toDataURL("image/jpeg", 0.8);
}
