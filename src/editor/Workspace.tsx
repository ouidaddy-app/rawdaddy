import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { writeCube } from "../engine/lut";
import { aspectRatio, geometryMatrix, turned } from "../edit/geometry";
import { applyLook, changedKeys, effective, emptyEdit, GROUPS, neutral, normalizePartial, setParam, type Edit, type EditParams, type ParamKey } from "../edit/model";
import type { ExtLut } from "../edit/render.worker";
import { geometryOnly, lutOf, makeCanvas, previewQueue, rawSet, rawTone, render } from "../edit/renderClient";
import { lutParamsForRaw, shrinkLinear, toneKey, toneOf, type RawTone } from "../raw/tone";
import { writePreset } from "../edit/xmpPreset";
import { maxSide } from "../lib/applyClient";
import { photoCanvas } from "../lib/decode";
import { canShareFile, isIOS, shareFiles } from "../lib/exportLut";
import { getPhoto, renameProject, saveProject, useProjects, type Project } from "../lib/library";
import { download, safeFilename } from "../lib/store";
import { BeforeAfter } from "../components/BeforeAfter";
import { Icon } from "../components/icons";
import { Modal } from "../components/Modal";
import { Tip } from "../components/Tip";
import { SendToStrip } from "../components/SendToStrip";
import { TipNudge } from "../components/TipNudge";
import { countSaves } from "../lib/tip";
import { useMsg, useT } from "../i18n";
import { useGo } from "../i18n/link";
import { ColorPanel, CurvePanel, DetailPanel, EffectsPanel, GeometryPanel, GradingPanel, LightPanel, MixerPanel, PANEL_IDS, PANEL_LABEL, panelChanged, type PanelId, type PanelProps } from "./Adjust";
import { CropOverlay } from "./CropOverlay";
import { Loupe } from "./Loupe";
import type { RawInfo } from "../raw/raw";
import { LooksPanel, type LooksTab } from "./LooksPanel";
import { SavePresetDialog } from "./SavePresetDialog";
import { DEFAULT_BRUSH, MaskOverlay, MasksPanel, type BrushState } from "./Masks";
import { DEFAULT_SPOT_TOOL, SpotOverlay, SpotsPanel, type SpotTool } from "./Spots";
import { MotionOverlay, MotionPanel } from "./Motion";
import { copySettings, pasteInto, readClip } from "../lib/batch";
import { hasEffect, newMask, oklab8, type Mask } from "../edit/masks";
import { findSource, healCanvas, type Spot } from "../edit/spots";
import { DEFAULT_RAW, rawKey, type RawDev } from "../raw/dev";
import { RAW_EXT } from "../raw/raw";
import { Section, Slider } from "./Slider";
import { AppliedDialog, SidecarDialog } from "./Lightroom";
import type { SidecarLine, SidecarRead } from "../edit/lightroom";
import { extLut, thumbSource, type ThumbSource } from "./thumbs";

type Src = { canvas: HTMLCanvasElement; width: number; height: number; fullWidth: number; fullHeight: number };
type Side = "raw" | "masks" | "spots" | "motion";
const PREVIEW = 1600;
const same = (a: Edit, b: Edit) => JSON.stringify(a) === JSON.stringify(b);

function Pixels({ img, className = "", style, onDoubleClick }: { img: ImageData; className?: string; style?: React.CSSProperties; onDoubleClick?: (e: React.MouseEvent) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    c.width = img.width;
    c.height = img.height;
    c.getContext("2d")!.putImageData(img, 0, 0);
  }, [img]);
  return <canvas ref={ref} className={className} style={style} onDoubleClick={onDoubleClick} />;
}

function thumbOf(img: ImageData): string {
  const s = Math.min(1, 360 / Math.max(img.width, img.height));
  const { c: a, ctx: ax } = makeCanvas(img.width, img.height);
  ax.putImageData(img, 0, 0);
  const { c, ctx } = makeCanvas(Math.max(1, Math.round(img.width * s)), Math.max(1, Math.round(img.height * s)));
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(a, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.78);
}

export function Workspace({ project: initial, startLook }: { project: Project; startLook?: Parameters<typeof applyLook>[1] | null }) {
  const t = useT();
  const msg = useMsg();
  const go = useGo();
  const [project, setProject] = useState(initial);
  const [edit, setEdit] = useState<Edit>(initial.edit);
  const [hist, setHist] = useState(() => ({ list: initial.history.length ? initial.history : [initial.edit], at: Math.min(initial.at ?? 0, Math.max(0, initial.history.length - 1)) }));
  const [src, setSrc] = useState<Src | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [img, setImg] = useState<ImageData | null>(null);
  const [ext, setExt] = useState<ExtLut | null>(null);
  const [view, setView] = useState<"edit" | "compare" | "crop">("edit");
  const [holding, setHolding] = useState(false);
  const [zoom, setZoom] = useState<"fit" | "100">("fit");
  const [full, setFull] = useState<ImageData | null>(null);
  const [fullBusy, setFullBusy] = useState(false);
  const [frame, setFrame] = useState<ImageData | null>(null);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [dialog, setDialog] = useState<"export" | "preset" | "sidecar" | null>(null);
  const [sidecar, setSidecar] = useState<{ name: string; xmp: string; report: SidecarLine[] } | null>(null);
  const [applied, setApplied] = useState<(SidecarRead & { file: string }) | null>(null);
  const xmpInput = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"looks" | PanelId | Side>("looks");
  const [looksTab, setLooksTab] = useState<LooksTab>("daddy");
  const [open, setOpen] = useState<Record<PanelId, boolean>>(() => {
    try {
      return { light: true, color: true, mixer: false, curve: false, grading: false, effects: false, detail: false, geometry: false, ...JSON.parse(localStorage.getItem("rd.panels") ?? "{}") };
    } catch {
      return { light: true, color: true, mixer: false, curve: false, grading: false, effects: false, detail: false, geometry: false };
    }
  });
  const [side, setSide] = useState<Record<Side, boolean>>({ raw: true, masks: false, spots: false, motion: false });
  const [spotTool, setSpotToolRaw] = useState<SpotTool>(DEFAULT_SPOT_TOOL);
  const [spotSel, setSpotSel] = useState<string | null>(null);
  const [maskSel, setMaskSelRaw] = useState<string | null>(null);
  const [brush, setBrush] = useState<BrushState>(DEFAULT_BRUSH);
  const [picking, setPicking] = useState(false);
  const [developing, setDeveloping] = useState(false);
  const [commitTick, setCommitTick] = useState(0);
  const thumbSrc = useMemo<ThumbSource | null>(() => (src ? thumbSource(`proj:${project.id}`, src.canvas) : null), [src, project.id]);
  const eff = useMemo(() => effective(edit), [edit]);
  const isRaw = RAW_EXT.test(project.fileName ?? "");
  const dev: RawDev = edit.raw ?? DEFAULT_RAW;
  const rawK = isRaw ? rawKey(dev) : "";
  const long = Math.max(project.width, project.height);
  const masks = edit.masks;
  const liveMasks = useMemo(() => masks.filter(hasEffect), [masks]);
  // what the renderer needs: masks with an effect, and the one motion blur is limited to
  const motionMask = edit.params.motion?.mask ?? "";
  const renderMasks = useMemo(() => masks.filter((m) => hasEffect(m) || (motionMask && m.id === motionMask)), [masks, motionMask]);
  // selecting a mask sets the pointer's job: a brush mask paints, the others start with their handles
  const setMaskSel = (id: string | null, k?: Mask["kind"]) => {
    setMaskSelRaw(id);
    if (id) setSpotToolRaw((x) => ({ ...x, on: false, visualize: false }));
    setPicking(false);
    const kind = k ?? masks.find((x) => x.id === id)?.kind;
    setBrush((b) => ({ ...b, mode: kind === "brush" ? "add" : "off" }));
  };
  // RAW photos: tone comes from the 16-bit data, so the colour LUT skips those sliders
  const rp = useMemo(() => (isRaw ? lutParamsForRaw(eff) : eff), [isRaw, eff]);
  const tk = isRaw ? toneKey(eff) : "";
  const rawRef = useRef<{ key: string; width: number; height: number; fullWidth: number; fullHeight: number; info: RawInfo; scale: number } | null>(null);
  const [centre, setCentre] = useState<[number, number]>([0.5, 0.5]);
  const [rawReady, setRawReady] = useState<string | null>(null);
  const [orig, setOrig] = useState<HTMLCanvasElement | null>(null);

  const say = useCallback((text: string, bad = false) => {
    setToast({ text, bad });
    window.setTimeout(() => setToast((x) => (x?.text === text ? null : x)), 3800);
  }, []);

  /* ---------- load the photo ---------- */
  useEffect(() => {
    let live = true;
    (async () => {
      const b = await getPhoto(project.id);
      if (!b) return live && setErr(t("The photo for this project is missing. It may have been cleared with the browser's site data."));
      setBlob(b);
      setDeveloping(isRaw);
      try {
        if (isRaw) {
          // develop once at half size, keep the 16-bit data in the worker; tone changes re-render from it
          const { developCached } = await import("../raw/raw");
          const d = await developCached(b, dev, "preview");
          const s = shrinkLinear(d.lin, d.width, d.height, isIOS() ? 2048 : 2560);
          const key = `${project.id}|${rawK}`;
          await rawSet(key, s.lin, s.width, s.height, d.scale);
          if (!live) return;
          rawRef.current = { key, width: s.width, height: s.height, fullWidth: d.info.width || d.width * 2, fullHeight: d.info.height || d.height * 2, info: d.info, scale: d.scale };
          const n = await rawTone(key, toneOf(neutral()), s.width, s.height);
          const { c, ctx } = makeCanvas(s.width, s.height);
          ctx.putImageData(n, 0, 0);
          if (live) {
            setOrig(c);
            setRawReady(key);
          }
          return;
        }
        const s = await photoCanvas(b, isIOS() ? 2048 : 2560);
        if (live) setSrc(s);
      } catch (e) {
        if (live) setErr(msg(e instanceof Error ? e.message : String(e)));
      } finally {
        if (live) setDeveloping(false);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, rawK]);

  // RAW tone: re-render the 8-bit picture from the 16-bit data whenever its sliders move (latest wins)
  const toneJob = useRef<{ busy: boolean; next: string | null }>({ busy: false, next: null });
  const effRef = useRef(eff);
  effRef.current = eff;
  useEffect(() => {
    if (!rawReady) return;
    const job = toneJob.current;
    job.next = rawReady;
    if (job.busy) return;
    const pump = async () => {
      while (job.next) {
        const key = job.next;
        job.next = null;
        job.busy = true;
        const r = rawRef.current;
        if (!r || r.key !== key) break;
        try {
          const img = await rawTone(key, toneOf(effRef.current), r.width, r.height);
          const { c, ctx } = makeCanvas(r.width, r.height);
          ctx.putImageData(img, 0, 0);
          if (rawRef.current?.key === key) setSrc({ canvas: c as HTMLCanvasElement, width: r.width, height: r.height, fullWidth: r.fullWidth, fullHeight: r.fullHeight });
        } catch (e) {
          say(msg(e instanceof Error ? e.message : String(e)), true);
        }
        if (toneJob.current.next === null) break;
      }
      job.busy = false;
      if (job.next) pump();
    };
    pump();
  }, [rawReady, tk]); // eslint-disable-line react-hooks/exhaustive-deps

  // a look asked for in the address (from Preset Studio or Fuji Studio)
  useEffect(() => {
    if (!startLook) return;
    setEdit((e) => applyLook(e, startLook, 1));
    setCommitTick((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- the LUT layer ---------- */
  useEffect(() => {
    let live = true;
    extLut(edit.lut).then((x) => live && setExt(x));
    return () => {
      live = false;
    };
  }, [edit.lut?.id, edit.lut?.amount]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- spot removal: applied to the picture before everything else ---------- */
  const spots = useMemo(() => edit.spots ?? [], [edit.spots]);
  const spotKey = JSON.stringify(spots);
  const healed = useMemo<Src | null>(() => {
    if (!src || !spots.length) return src;
    const { c, ctx } = makeCanvas(src.width, src.height);
    ctx.drawImage(src.canvas, 0, 0);
    healCanvas(ctx as CanvasRenderingContext2D, spots, src.width, src.height);
    return { ...src, canvas: c as HTMLCanvasElement };
  }, [src, spotKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const healedRef = useRef(healed);
  healedRef.current = healed;
  const setSpots = (list: Spot[]) => setEdit((e) => ({ ...e, spots: list }));
  const setSpotTool = (x: SpotTool) => {
    if (x.on || x.visualize) setMaskSel(null);
    setSpotToolRaw(x);
  };
  /** Where a new spot copies from: the best match around it, on the picture as it now is. */
  const pickSource = (pts: number[], r: number) => {
    const h = healedRef.current;
    if (!h) return { dx: 0.05, dy: 0 };
    const ctx = (h.canvas as HTMLCanvasElement).getContext("2d")!;
    const W = h.width, H = h.height, R = r * H;
    const px = pts.map((v, i) => v * (i % 2 ? H : W));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < px.length; i += 2) [x0, x1, y0, y1] = [Math.min(x0, px[i]), Math.max(x1, px[i]), Math.min(y0, px[i + 1]), Math.max(y1, px[i + 1])];
    const reach = 6 * R + Math.max(x1 - x0, y1 - y0) * 2 + 4;
    const bx = Math.max(0, Math.floor(x0 - reach)), by = Math.max(0, Math.floor(y0 - reach));
    const bw = Math.min(W, Math.ceil(x1 + reach)) - bx, bh = Math.min(H, Math.ceil(y1 + reach)) - by;
    const img = ctx.getImageData(bx, by, bw, bh);
    const { ox, oy } = findSource(img.data, bw, bh, px.map((v, i) => v - (i % 2 ? by : bx)), R);
    return { dx: ox / W, dy: oy / H };
  };

  /* ---------- preview ---------- */
  const queue = useMemo(() => previewQueue((im) => setImg(im), (e) => say(e.message, true)), [say]);
  useEffect(() => {
    if (healed && (!edit.lut || ext)) queue.schedule(healed.canvas, healed.width, healed.height, rp, PREVIEW, ext, renderMasks);
  }, [healed, rp, ext, queue, edit.lut, renderMasks]);

  // the whole frame, for cropping
  const frameKey = `${eff.rotate}|${eff.flipH}|${eff.straighten}`;
  useEffect(() => {
    if (view !== "crop" || !healed) return;
    let live = true;
    render(healed.canvas, healed.width, healed.height, { ...rp, crop: { x: 0, y: 0, w: 1, h: 1 } }, 1400, 33, ext, renderMasks).then((f) => live && setFrame(f));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, healed, frameKey, ext, renderMasks, JSON.stringify({ ...eff, crop: 0 })]);

  // 100 % zoom: the full-size photo, rendered after a pause in editing
  const fullSrc = useRef<Src | null>(null);
  useEffect(() => {
    fullSrc.current = null;
  }, [rawK]);
  useEffect(() => {
    // RAW files use the loupe instead (only the visible area is developed at full size)
    if (zoom !== "100" || !blob || isRaw) return;
    let live = true;
    setFullBusy(true);
    const id = window.setTimeout(async () => {
      try {
        // RAW: the developed 16-bit data is cached; the tone is applied again for each change
        const s0 = isRaw ? await photoCanvas(blob, maxSide(), { dev, long, detail: "standard", tone: toneOf(eff) }) : (fullSrc.current ??= await photoCanvas(blob, maxSide()));
        let s = s0;
        if (spots.length) {
          const { c, ctx } = makeCanvas(s0.width, s0.height);
          ctx.drawImage(s0.canvas, 0, 0);
          healCanvas(ctx as CanvasRenderingContext2D, spots, s0.width, s0.height);
          s = { ...s0, canvas: c as HTMLCanvasElement };
        }
        const out = await render(s.canvas, s.width, s.height, rp, Infinity, 33, ext, renderMasks);
        if (live) setFull(out);
      } catch (e) {
        if (live) say(msg(e instanceof Error ? e.message : String(e)), true);
      } finally {
        if (live) setFullBusy(false);
      }
    }, 350);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [zoom, blob, eff, ext, say, msg, renderMasks, rawK, spotKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- history and saving ---------- */
  const editRef = useRef(edit);
  editRef.current = edit;
  const histRef = useRef(hist);
  histRef.current = hist;
  const saveTimer = useRef(0);
  const imgRef = useRef(img);
  imgRef.current = img;

  const persist = useCallback(
    (e: Edit, h: { list: Edit[]; at: number }) => {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        const thumb = imgRef.current ? thumbOf(imgRef.current) : project.thumb;
        const next = { ...project, edit: e, history: h.list, at: h.at, thumb };
        setProject(next);
        saveProject(next).catch(() => say(t("Couldn't save to this device. The browser's storage may be full."), true));
      }, 700);
    },
    [project, say, t],
  );

  // one history step per commit: the effect also re-runs when `persist` changes (after every save),
  // and must not turn the edits made since into extra steps
  const handledTick = useRef(0);
  useEffect(() => {
    if (!commitTick || handledTick.current === commitTick) return;
    handledTick.current = commitTick;
    const e = editRef.current, h = histRef.current;
    if (same(e, h.list[h.at])) return;
    const list = [...h.list.slice(0, h.at + 1), e];
    const nh = { list, at: list.length - 1 };
    setHist(nh);
    persist(e, nh);
  }, [commitTick, persist]);
  const commit = useCallback(() => setCommitTick((n) => n + 1), []);

  const step = useCallback(
    (d: -1 | 1) => {
      const h = histRef.current;
      const at = h.at + d;
      if (at < 0 || at >= h.list.length) return;
      const nh = { ...h, at };
      setHist(nh);
      setEdit(h.list[at]);
      persist(h.list[at], nh);
    },
    [persist],
  );

  const set = useCallback(<K extends ParamKey>(key: K, value: EditParams[K]) => setEdit((e) => setParam(e, key, value)), []);
  const panel: PanelProps = { p: eff, set, commit };

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing = tag === "TEXTAREA" || (tag === "INPUT" && !["range", "checkbox", "radio", "button"].includes((e.target as HTMLInputElement).type));
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        step(e.shiftKey ? 1 : -1);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y" && !typing) {
        e.preventDefault();
        step(1);
      } else if (e.key === "\\" && !typing) setHolding(true);
    };
    const up = (e: KeyboardEvent) => e.key === "\\" && setHolding(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [step]);

  // save straight away when leaving
  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  const before = useMemo(() => (src && (holding || view === "compare") ? geometryOnly(isRaw && orig ? orig : src.canvas, src.width, src.height, eff, PREVIEW) : null), [src, holding, view, eff, isRaw, orig]);

  /* ---------- look exports ---------- */
  const lookValues = () => {
    const keys = changedKeys(eff).filter((k) => !GROUPS.geometry.includes(k));
    return Object.fromEntries(keys.map((k) => [k, eff[k]])) as Partial<EditParams>;
  };
  const spatialNote = () =>
    eff.grain.amount || eff.clarity || eff.sharpness || eff.vignette.amount ? " " + t("Grain, clarity, sharpening and vignette can't be in a LUT, so they're left out.") : "";
  const exportLook = async (kind: "xmp" | "cube" | "profile") => {
    const name = project.name;
    try {
      if (kind === "xmp") {
        if (edit.lut) say(t("The LUT layer can't go into a Lightroom preset; everything else is in it."));
        download(writePreset(lookValues(), { name, rendered: true }), `${safeFilename(name)}.xmp`, "application/rdf+xml");
        return;
      }
      const lut = await lutOf(eff, 33, ext);
      if (kind === "cube") {
        download(writeCube(Float64Array.from(lut), 33, name), `${safeFilename(name)}.cube`);
      } else {
        const { writeLookProfile } = await import("../engine/xmp");
        download(writeLookProfile(lut, 33, name), `${safeFilename(name)} profile.xmp`, "application/rdf+xml");
      }
      const note = spatialNote();
      if (note) say(note.trim());
    } catch (e) {
      say(msg(e instanceof Error ? e.message : String(e)), true);
    }
  };

  /* ---------- Lightroom round-trip ---------- */
  // the photo as the camera stored it: upright size, the camera's turn and white balance
  const photoInfo = async () => {
    const info = rawRef.current?.info ?? (isRaw && blob ? await (await import("../raw/raw")).rawInfo(blob) : null);
    return { width: info?.width || project.width, height: info?.height || project.height, cameraFlip: info?.flip ?? 0, asShot: info?.asShot };
  };
  const openSidecar = async () => {
    try {
      const { writeSidecar, sidecarName } = await import("../edit/lightroom");
      const { xmp, report } = writeSidecar({ edit, params: eff, ...(await photoInfo()) });
      setSidecar({ name: sidecarName(project.fileName ?? project.name + ".raw"), xmp, report });
      setDialog("sidecar");
    } catch (e) {
      say(msg(e instanceof Error ? e.message : String(e)), true);
    }
  };
  const applyXmp = async (f: File) => {
    try {
      const { readSidecar } = await import("../edit/lightroom");
      const text = await f.text();
      const p = edit.params;
      const base: Edit = { ...emptyEdit(isRaw ? dev : undefined), params: { ...neutral(), rotate: p.rotate, flipH: p.flipH, straighten: p.straighten, crop: p.crop, aspect: p.aspect }, ...(edit.spots ? { spots: edit.spots } : {}) };
      const r = readSidecar(text, f.name, { ...(await photoInfo()), base });
      setEdit(r.edit);
      setMaskSel(null);
      commit();
      setApplied({ ...r, file: f.name });
    } catch (e) {
      say(msg(e instanceof Error ? e.message : String(e)), true);
    }
  };

  // phones: the photo stays pinned under the top bar while the sliders scroll beneath it. It starts
  // large and eases down to a compact size once you scroll into the controls (and back at the top).
  const [docked, setDocked] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023.98px)");
    let raf = 0;
    const check = () => {
      raf = 0;
      if (!mq.matches) return setDocked(false);
      const y = window.scrollY;
      // a wide gap between the two thresholds, so the change in height can't flip it back
      setDocked((d) => (d ? y > 4 : y > 28));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    mq.addEventListener("change", check);
    return () => {
      window.removeEventListener("scroll", onScroll);
      mq.removeEventListener("change", check);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  if (err) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <p className="text-[17px] font-bold">{t("Couldn't open this project")}</p>
        <p className="mt-2 text-ink-2">{err}</p>
        <button type="button" className="btn mt-6" onClick={() => go("editor")}>
          {t("Back to your photos")}
        </button>
      </div>
    );
  }

  const shown = holding && before ? before : img;
  // masks sit next to light and colour (where Lightroom puts masking), not at the end of a long list
  const order: (PanelId | Side)[] = [...(isRaw ? (["raw"] as const) : []), "light", "color", "masks", "spots", "motion", ...PANEL_IDS.filter((x) => x !== "light" && x !== "color")];
  const tabs: ("looks" | PanelId | Side)[] = ["looks", ...order];
  const setMasks = (list: Mask[]) => setEdit((e) => ({ ...e, masks: list }));
  const rawPanel = (
    <RawPanel
      dev={dev}
      busy={developing}
      p={eff}
      set={set}
      commit={commit}
      iso={rawRef.current?.info.iso}
      zoomed={zoom === "100"}
      onZoom={() => setZoom("100")}
      onChange={(d) => {
        setEdit((e) => ({ ...e, raw: d }));
        commit();
      }}
    />
  );
  const masksPanel = (
    <MasksPanel masks={masks} selected={maskSel} onSelect={setMaskSel} onChange={setMasks} commit={commit} brush={brush} setBrush={setBrush} picking={picking} setPicking={setPicking} />
  );
  const overlayMask = maskSel && view === "edit" && zoom === "fit" && !holding ? (masks.find((x) => x.id === maskSel) ?? null) : null;
  // a small copy of the photo before adjustments, so the mask's tint can show its ranges
  const geoKeyForTint = JSON.stringify([eff.rotate, eff.flipH, eff.straighten, eff.crop]);
  const tintSrc = useMemo(() => (healed && overlayMask ? geometryOnly(healed.canvas, healed.width, healed.height, eff, 200) : null), [healed, !!overlayMask, geoKeyForTint]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The colour range from a tap on the photo: the average of a few pixels there, before adjustments. */
  const pickColour = (u: number, v: number) => {
    if (!src || !maskSel) return;
    const g = geometryOnly(src.canvas, src.width, src.height, eff, 900);
    const cx = Math.round(u * (g.width - 1)), cy = Math.round(v * (g.height - 1));
    let r = 0, gg = 0, b = 0, n = 0;
    for (let y = Math.max(0, cy - 2); y <= Math.min(g.height - 1, cy + 2); y++)
      for (let x = Math.max(0, cx - 2); x <= Math.min(g.width - 1, cx + 2); x++) {
        const i = (y * g.width + x) * 4;
        r += g.data[i];
        gg += g.data[i + 1];
        b += g.data[i + 2];
        n++;
      }
    const [L, a, bb] = oklab8(Math.round(r / n), Math.round(gg / n), Math.round(b / n));
    setMasks(masks.map((x) => (x.id === maskSel ? { ...x, color: { L, a, b: bb, tol: x.color?.tol ?? 35 } } : x)));
    setPicking(false);
    commit();
  };
  const sideLabel: Record<Side, string> = { raw: t("RAW development"), masks: t("Masks"), spots: t("Remove spots"), motion: t("Motion blur") };
  /** Start a brush mask for the subject to keep sharp, and point the motion blur outside it. */
  const brushSubject = () => {
    const n = masks.filter((x) => x.kind === "brush").length + 1;
    const mk = newMask("brush", t("Brush {n}", { n }));
    setEdit((e) => ({ ...e, masks: [...e.masks, mk], params: { ...e.params, motion: { ...e.params.motion, mask: mk.id, outside: true } } }));
    commit();
    setSide((x) => ({ ...x, masks: true }));
    setTab("masks");
    setMaskSel(mk.id, "brush");
  };
  const motionPanel = <MotionPanel value={eff.motion} masks={masks} set={(mo) => set("motion", mo)} commit={commit} onAddSubject={brushSubject} />;
  const motionOpen = side.motion || tab === "motion";
  const spotsPanel = <SpotsPanel spots={spots} selected={spotSel} onSelect={setSpotSel} onChange={setSpots} commit={commit} tool={spotTool} setTool={setSpotTool} />;
  const spotsOverlay = (spotTool.on || spotTool.visualize) && view === "edit" && zoom === "fit" && !holding && !overlayMask;
  const dock = !!img && view === "edit";
  const spotM = src && img ? geometryMatrix(src.width, src.height, eff, img.width, img.height) : null;
  const panels: Record<PanelId, React.ReactNode> = {
    light: <LightPanel {...panel} />,
    color: <ColorPanel {...panel} />,
    mixer: <MixerPanel {...panel} />,
    curve: <CurvePanel {...panel} />,
    grading: <GradingPanel {...panel} />,
    effects: <EffectsPanel {...panel} />,
    detail: <DetailPanel {...panel} />,
    geometry: <GeometryPanel {...panel} width={src?.width ?? project.width} height={src?.height ?? project.height} cropping={view === "crop"} onCrop={(on) => setView(on ? "crop" : "edit")} />,
  };
  const looks = (
    <LooksPanel
      src={thumbSrc}
      edit={edit}
      tab={looksTab}
      setTab={setLooksTab}
      onApply={(l, keepAmount) => {
        // moving between Daddy Recipes (another film, version or step) swaps the look rather than
        // stacking it on the last one
        setEdit((e) => (e.look?.id.startsWith("daddy:") && l.id.startsWith("daddy:") ? { ...e, look: { ...l, values: normalizePartial(l.values), amount: keepAmount ? e.look.amount : 1 } } : applyLook(e, l, 1)));
        commit();
      }}
      onClear={() => {
        setEdit((e) => ({ ...e, look: null }));
        commit();
      }}
      onAmount={(a, c) => {
        setEdit((e) => (e.look ? { ...e, look: { ...e.look, amount: a } } : e));
        if (c) commit();
      }}
      onLut={(l) => {
        setEdit((e) => ({ ...e, lut: l ? { id: l.id, name: l.name, amount: 1 } : null }));
        commit();
      }}
      onLutAmount={(a, c) => {
        setEdit((e) => (e.lut ? { ...e, lut: { ...e.lut, amount: a } } : e));
        if (c) commit();
      }}
    />
  );
  const [W, H] = src ? turned(src.width, src.height, eff.rotate) : [1, 1];
  const ratio = aspectRatio(eff.aspect, W, H);
  const iconBtn = "inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-[10px] text-ink-2 hover:bg-well hover:text-ink disabled:opacity-35 disabled:hover:bg-transparent aria-pressed:bg-tint aria-pressed:text-ink";

  return (
    <div className="flex min-w-0 flex-col gap-2 [overflow-anchor:none]">
      {/* toolbar */}
      <div className="card flex flex-wrap items-center gap-1 px-2 py-1.5">
        <button type="button" className={iconBtn} onClick={() => go("editor")} aria-label={t("Back to your photos")} title={t("Back to your photos")}>
          <Icon name="chevronRight" size={18} className="rotate-180" />
        </button>
        <label htmlFor="pname" className="sr-only">
          {t("Project name")}
        </label>
        <input
          id="pname"
          value={project.name}
          onChange={(e) => setProject({ ...project, name: e.target.value })}
          onBlur={(e) => renameProject(project.id, e.target.value.trim() || initial.name)}
          className="min-w-[7rem] max-w-[16rem] flex-1 rounded-[10px] border border-transparent bg-transparent px-2 py-1.5 text-[15px] font-bold hover:border-rule focus:border-rule focus:bg-well focus:outline-none"
        />
        <span className="mx-1 hidden h-6 w-px bg-rule sm:block" aria-hidden />
        <button type="button" className={iconBtn} onClick={() => step(-1)} disabled={hist.at <= 0} aria-label={t("Undo")} title={`${t("Undo")} (⌘Z)`}>
          <Icon name="undo" size={18} />
        </button>
        <button type="button" className={iconBtn} onClick={() => step(1)} disabled={hist.at >= hist.list.length - 1} aria-label={t("Redo")} title={`${t("Redo")} (⇧⌘Z)`}>
          <Icon name="redo" size={18} />
        </button>
        <button
          type="button"
          className={`${iconBtn} px-2.5 text-[13px] font-semibold`}
          onPointerDown={() => setHolding(true)}
          onPointerUp={() => setHolding(false)}
          onPointerLeave={() => setHolding(false)}
          onKeyDown={(e) => (e.key === " " || e.key === "Enter") && setHolding(true)}
          onKeyUp={() => setHolding(false)}
          aria-pressed={holding}
          title={t("Hold to see the original (\\ key)")}
        >
          {t("Original")}
        </button>
        <button type="button" className={iconBtn} onClick={() => setView(view === "compare" ? "edit" : "compare")} aria-pressed={view === "compare"} aria-label={t("Compare side by side")} title={t("Compare side by side")}>
          <Icon name="compare" size={18} />
        </button>
        <button type="button" className={iconBtn} onClick={() => setView(view === "crop" ? "edit" : "crop")} aria-pressed={view === "crop"} aria-label={t("Crop")} title={t("Crop")}>
          <Icon name="crop" size={18} />
        </button>
        <button type="button" className={`${iconBtn} px-2.5 text-[13px] font-semibold`} onClick={() => setZoom(zoom === "fit" ? "100" : "fit")} aria-pressed={zoom === "100"} title={t("Zoom")}>
          <Icon name="zoom" size={17} />
          <span>{zoom === "fit" ? t("Fit") : "100%"}</span>
        </button>
        <div className="ml-auto flex items-center gap-1.5">
          <details className="relative" onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setTimeout(() => document.addEventListener("click", () => (e.target as HTMLDetailsElement).removeAttribute("open"), { once: true }))}>
            <summary className="btn ghost sm list-none marker:hidden [&::-webkit-details-marker]:hidden">{t("Look")}</summary>
            <div className="card absolute right-0 z-30 mt-1.5 grid min-w-64 gap-0.5 p-1.5 shadow-[var(--shadow-lg)]">
              {[
                ["copy", t("Copy settings"), t("To paste on other photos, here or in My Library")],
                ...(readClip() ? [["paste", t("Paste settings"), t("From {name}, keeping this photo's crop", { name: readClip()!.from })]] : []),
                ["preset", t("Save as preset…"), t("Reuse these adjustments in Preset Studio")],
                ...(isRaw ? [["sidecar", t("Lightroom sidecar (.xmp)"), t("Settings, crop and masks, to keep next to {file}", { file: project.fileName ?? "" })]] : []),
                ["xmp", t("Lightroom preset (.xmp)"), t("Adjustments Lightroom and Camera Raw can read")],
                ["cube", t("LUT (.cube)"), t("The colour, for video and other apps")],
                ["profile", t("Lightroom profile (.xmp)"), t("The colour as a profile with an Amount slider")],
                ["applyxmp", t("Apply Lightroom settings (.xmp)…"), t("From a Lightroom sidecar or preset, with its masks and crop")],
              ].map(([id, label, sub]) => (
                <button
                  key={id}
                  type="button"
                  className="rounded-[10px] px-3 py-2 text-left hover:bg-well"
                  onClick={() => {
                    if (id === "copy") {
                      copySettings(edit, project.name);
                      say(t("Settings copied. Paste them on another photo, or on several from My Library."));
                    } else if (id === "paste") {
                      const c = readClip();
                      if (!c) return;
                      setEdit((e) => pasteInto(e, c.edit, { geometry: false, masks: true }));
                      setMaskSel(null);
                      commit();
                      say(t("Pasted the settings of {name}.", { name: c.from }));
                    } else if (id === "preset") setDialog("preset");
                    else if (id === "sidecar") openSidecar();
                    else if (id === "applyxmp") xmpInput.current?.click();
                    else exportLook(id as "xmp" | "cube" | "profile");
                  }}
                >
                  <span className="block text-[14px] font-semibold">{label}</span>
                  <span className="block text-[12.5px] text-ink-3">{sub}</span>
                </button>
              ))}
              <div className="my-1 border-t border-rule" />
              <button
                type="button"
                className="rounded-[10px] px-3 py-2 text-left text-[14px] font-semibold text-err hover:bg-well"
                onClick={() => {
                  setEdit(emptyEdit(isRaw ? DEFAULT_RAW : undefined));
                  setMaskSel(null);
                  commit();
                }}
              >
                {t("Reset all adjustments")}
              </button>
            </div>
          </details>
          <button type="button" className="btn sm" onClick={() => setDialog("export")} disabled={!src}>
            <Icon name="download" size={16} />
            {t("Export")}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 lg:h-[calc(100dvh-150px)] lg:min-h-[560px] lg:grid-cols-[248px_minmax(0,1fr)_316px]">
        {/* looks rail (desktop) */}
        <aside className="card hidden min-h-0 overflow-y-auto p-3 lg:block" aria-label={t("Looks")}>
          {looks}
        </aside>

        {/* photo */}
        {/* phones: in the editor the photo stays on screen as the controls scroll under it */}
        <section
          aria-label={t("Photo")}
          data-docked={dock ? (docked ? "compact" : "full") : undefined}
          className={`canvas-ground relative flex min-h-[42dvh] items-center justify-center overflow-hidden rounded-[var(--radius-card,18px)] lg:min-h-0 ${dock ? `photo-dock max-lg:sticky max-lg:top-[calc(env(safe-area-inset-top)+58px)] max-lg:z-20 max-lg:h-[var(--ph)] max-lg:min-h-0 ${docked ? "max-lg:shadow-[0_0_0_8px_var(--bg),var(--shadow-lg)]" : ""}` : ""}`}
          style={dock ? ({ "--ph": docked ? "38dvh" : "52dvh" } as React.CSSProperties) : undefined}
        >
          {!img && !err && (
            <>
              {/* the saved thumbnail, softened, while the photo opens (RAW files take a moment) */}
              {project.thumb && <img src={project.thumb} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-105 object-contain opacity-80 blur-md" />}
              <div className="shimmer absolute inset-0" aria-hidden />
            </>
          )}
          {view === "crop" && frame ? (
            <div className="flex h-full max-h-[58dvh] w-full items-center justify-center p-4 lg:max-h-full">
              <CropOverlay
                frame={frame}
                crop={eff.crop}
                ratio={ratio}
                onChange={(c) => {
                  set("crop", c);
                  if (eff.aspect === "original" && ratio && Math.abs((c.w * W) / (c.h * H) - ratio) > 0.01) set("aspect", "free");
                }}
                onCommit={commit}
              />
            </div>
          ) : zoom === "100" && isRaw && blob && rawRef.current && rawReady ? (
            <Loupe
              raw={{ blob, dev, info: rawRef.current.info, scale: rawRef.current.scale }}
              tone={toneOf(eff)}
              params={rp}
              preview={img}
              ext={ext}
              masks={renderMasks}
              spots={spots}
              centre={centre}
              onCentre={setCentre}
              onError={(m) => say(msg(m), true)}
            />
          ) : zoom === "100" ? (
            <div className="absolute inset-0 overflow-auto">
              {full ? <Pixels img={full} style={{ width: full.width / (window.devicePixelRatio || 1), maxWidth: "none" }} /> : null}
              {fullBusy && (
                <p className="absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1 text-[12.5px] font-semibold text-white" role="status">
                  {t("Rendering full size…")}
                </p>
              )}
            </div>
          ) : view === "compare" && img && before ? (
            <div className="w-full p-3" style={{ maxWidth: `calc(min(56dvh, 100dvh - 260px) * ${img.width / img.height})` }}>
              <BeforeAfter before={before} after={img} className="rounded-lg" />
            </div>
          ) : shown ? (
            <div className="relative max-w-full">
              <Pixels
                img={shown}
                className={`block h-auto w-auto max-w-full lg:max-h-[calc(100dvh-170px)] ${dock ? "max-h-[calc(var(--ph)-16px)]" : "max-h-[56dvh]"}`}
                onDoubleClick={(e) => {
                  // RAW: look at this spot at full resolution
                  if (!isRaw || overlayMask || spotTool.on) return;
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  setCentre([(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]);
                  setZoom("100");
                }}
              />
              {overlayMask && img && (
                <MaskOverlay
                  mask={overlayMask}
                  crop={eff.crop}
                  width={img.width}
                  height={img.height}
                  onChange={(mk) => setMasks(masks.map((x) => (x.id === mk.id ? mk : x)))}
                  onCommit={commit}
                  brush={brush}
                  picking={picking}
                  onPick={pickColour}
                  src={tintSrc}
                />
              )}
              {motionOpen && view === "edit" && zoom === "fit" && !holding && !overlayMask && !spotsOverlay && img && (
                <MotionOverlay value={eff.motion} crop={eff.crop} onChange={(mo) => set("motion", mo)} onCommit={commit} />
              )}
              {spotsOverlay && img && src && spotM && (
                <SpotOverlay
                  spots={spots}
                  selected={spotSel}
                  onSelect={setSpotSel}
                  onChange={setSpots}
                  onCommit={commit}
                  tool={spotTool}
                  setTool={setSpotTool}
                  srcW={src.width}
                  srcH={src.height}
                  M={spotM}
                  width={img.width}
                  height={img.height}
                  pickSource={pickSource}
                  visual={img}
                />
              )}
            </div>
          ) : null}
          {/* first-time tip, over the photo so the layout doesn't move */}
          {img && view === "edit" && zoom === "fit" && (
            <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 hidden justify-center lg:flex [&>*]:pointer-events-auto [&>*]:max-w-xl [&>*]:shadow-lg">
              {isRaw ? (
                <Tip id="raw-loupe">{t("Double-tap a spot to see it at full resolution. With RAW files, pulling Highlights down brings back bright areas the camera's JPEG would lose.")}</Tip>
              ) : (
                <Tip id="editor-basics">{t("Hold Original (or the \\ key) to compare with the photo as it came in. Every change is saved on this device as you go.")}</Tip>
              )}
            </div>
          )}
          {developing && (
            <p className="absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1 text-[12.5px] font-semibold text-white" role="status">
              {t("Developing the RAW file…")}
            </p>
          )}
          {holding && (
            <span className="absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1 text-[12.5px] font-semibold text-white">{t("Original")}</span>
          )}
          <AnimatePresence>
            {toast && (
              <m.p
                key={toast.text}
                role="status"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                className={`absolute bottom-3 left-1/2 max-w-[90%] -translate-x-1/2 rounded-xl px-3.5 py-2 text-center text-[13px] font-semibold shadow-lg ${toast.bad ? "bg-err text-white" : "bg-[var(--text)] text-[var(--bg)]"}`}
              >
                {toast.text}
              </m.p>
            )}
          </AnimatePresence>
        </section>

        {/* adjustments (desktop) */}
        <aside className="card hidden min-h-0 overflow-y-auto px-3 lg:block" aria-label={t("Adjustments")}>
          {order.map((id) =>
            id === "raw" ? (
              <Section key={id} title={sideLabel.raw} open={side.raw} badge={rawK !== rawKey(DEFAULT_RAW)} onToggle={() => setSide({ ...side, raw: !side.raw })}>
                {rawPanel}
              </Section>
            ) : id === "masks" ? (
              <Section
                key={id}
                title={sideLabel.masks}
                open={side.masks}
                badge={liveMasks.length > 0}
                onToggle={() => {
                  if (side.masks) setMaskSel(null);
                  setSide({ ...side, masks: !side.masks });
                }}
              >
                {masksPanel}
              </Section>
            ) : id === "motion" ? (
              <Section key={id} title={sideLabel.motion} open={side.motion} badge={eff.motion.amount > 0} onToggle={() => setSide({ ...side, motion: !side.motion })}>
                {motionPanel}
              </Section>
            ) : id === "spots" ? (
              <Section
                key={id}
                title={sideLabel.spots}
                open={side.spots}
                badge={spots.length > 0}
                onToggle={() => {
                  if (side.spots) setSpotTool({ ...spotTool, on: false, visualize: false });
                  setSide({ ...side, spots: !side.spots });
                }}
              >
                {spotsPanel}
              </Section>
            ) : (
              <Section
                key={id}
                title={t(PANEL_LABEL[id])}
                open={open[id]}
                badge={panelChanged(id, eff)}
                onToggle={() => {
                  const next = { ...open, [id]: !open[id] };
                  setOpen(next);
                  try {
                    localStorage.setItem("rd.panels", JSON.stringify(next));
                  } catch {
                    /* fine */
                  }
                }}
              >
                {panels[id]}
              </Section>
            ),
          )}
        </aside>

        {/* phones and tablets: one panel at a time under the photo */}
        <div className={`lg:hidden ${dock ? "pb-[26dvh] [&_*]:scroll-mt-[calc(env(safe-area-inset-top)+58px+38dvh+64px)]" : ""}`}>
          {/* phones: the first-time tip goes under the photo instead of over it */}
          {img && (isRaw ? (
            <Tip id="raw-loupe" className="mb-2">{t("Double-tap a spot to see it at full resolution. With RAW files, pulling Highlights down brings back bright areas the camera's JPEG would lose.")}</Tip>
          ) : (
            <Tip id="editor-basics" className="mb-2">{t("Hold Original (or the \\ key) to compare with the photo as it came in. Every change is saved on this device as you go.")}</Tip>
          ))}
          <div role="tablist" aria-label={t("Adjustments")} className={`-mx-2 flex gap-1.5 overflow-x-auto px-2 pb-2 [scrollbar-width:none] ${dock ? "sticky top-[calc(env(safe-area-inset-top)+58px+38dvh+8px)] z-10 bg-[var(--bg)] pt-1.5 shadow-[0_-8px_0_var(--bg)]" : ""}`}>
            {tabs.map((id) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  if (id !== "masks") setMaskSel(null);
                  if (id !== "spots") setSpotTool({ ...spotTool, on: false, visualize: false });
                }}
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13.5px] font-semibold ${tab === id ? "border-transparent bg-action text-action-ink" : "border-rule bg-panel text-ink-2"}`}
              >
                {id === "looks" ? t("Looks") : id === "raw" ? t("RAW") : id === "masks" || id === "spots" || id === "motion" ? sideLabel[id] : t(PANEL_LABEL[id])}
                {(id === "masks" ? liveMasks.length > 0 : id === "spots" ? spots.length > 0 : id === "motion" ? eff.motion.amount > 0 : id !== "looks" && id !== "raw" && panelChanged(id, eff)) && <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" aria-hidden />}
              </button>
            ))}
          </div>
          <div className="card p-3">{tab === "looks" ? looks : tab === "raw" ? rawPanel : tab === "masks" ? masksPanel : tab === "spots" ? spotsPanel : tab === "motion" ? motionPanel : panels[tab]}</div>
        </div>
      </div>

      <Filmstrip current={project.id} />

      <ExportDialog open={dialog === "export"} onClose={() => setDialog(null)} project={project} blob={blob} params={rp} ext={ext} masks={renderMasks} spots={edit.spots} raw={isRaw ? { dev, long, tone: toneOf(eff) } : null} />
      <input ref={xmpInput} type="file" accept=".xmp,application/rdf+xml" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => (e.target.files?.[0] && applyXmp(e.target.files[0]), (e.target.value = ""))} />
      <SidecarDialog
        open={dialog === "sidecar"}
        onClose={() => setDialog(null)}
        fileName={project.fileName ?? ""}
        sidecar={sidecar}
        onDownload={() => sidecar && download(sidecar.xmp, sidecar.name, "application/rdf+xml")}
      />
      <AppliedDialog result={applied} onClose={() => setApplied(null)} />
      <SavePresetDialog
        open={dialog === "preset"}
        onClose={() => setDialog(null)}
        params={eff}
        name={edit.look?.name ?? project.name}
        onSaved={(name) => say(t("Saved “{name}” to Preset Studio.", { name }))}
      />
    </div>
  );
}

/** Recent projects, to hop between photos (desktop). */
function Filmstrip({ current }: { current: string }) {
  const t = useT();
  const projects = useProjects();
  const go = useGo();
  const [shown, setShown] = useState(() => {
    try {
      return localStorage.getItem("rd.filmstrip") !== "0";
    } catch {
      return true;
    }
  });
  if (!projects || projects.length < 2) return null;
  return (
    <div className="hidden lg:block">
      <button
        type="button"
        className="min-h-8 px-1 text-[12.5px] font-semibold text-ink-3 hover:text-ink"
        aria-expanded={shown}
        onClick={() => {
          setShown(!shown);
          try {
            localStorage.setItem("rd.filmstrip", shown ? "0" : "1");
          } catch {
            /* fine */
          }
        }}
      >
        {shown ? t("Hide recent photos") : t("Show recent photos")}
      </button>
      {shown && (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {projects.slice(0, 24).map((p) => (
            <li key={p.id} className="shrink-0">
              <button
                type="button"
                onClick={() => go("editor", `?p=${p.id}`)}
                aria-current={p.id === current}
                title={p.name}
                className={`block h-16 w-24 overflow-hidden rounded-[10px] bg-well ${p.id === current ? "ring-2 ring-[var(--accent-edge)]" : "opacity-80 hover:opacity-100"}`}
              >
                <img src={p.thumb} alt={p.name} className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const FORMATS = [
  ["image/jpeg", "JPEG", "jpg"],
  ["image/png", "PNG", "png"],
  ["image/webp", "WebP", "webp"],
] as const;

function ExportDialog({
  open,
  onClose,
  project,
  blob,
  params,
  ext,
  masks,
  spots,
  raw,
}: {
  open: boolean;
  onClose: () => void;
  project: Project;
  blob: Blob | null;
  params: EditParams;
  ext: ExtLut | null;
  masks: Mask[];
  spots?: Spot[];
  raw: { dev: RawDev; long: number; tone: RawTone } | null;
}) {
  const t = useT();
  const msg = useMsg();
  const [fmt, setFmt] = useState<(typeof FORMATS)[number][0]>("image/jpeg");
  const [quality, setQuality] = useState(92);
  const [size, setSize] = useState<"full" | "4096" | "2048" | "1080">("full");
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<"standard" | "best">("standard");
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  // the photo just saved, offered to StripDaddy (blur, watermark, resize, compress)
  const [saved, setSaved] = useState<File | null>(null);
  const [nudge, setNudge] = useState(false);
  useEffect(() => {
    if (!open) {
      setSaved(null);
      setNudge(false);
    }
  }, [open]);
  const ext2 = FORMATS.find((f) => f[0] === fmt)![2];
  const filename = `${safeFilename(project.name)} (RAWDaddy).${ext2}`;
  const limit = Math.min(size === "full" ? Infinity : +size, maxSide());

  const make = async (): Promise<File> => {
    const s = await photoCanvas(blob!, limit, raw ? { ...raw, detail } : undefined, spots);
    const out = await render(s.canvas, s.width, s.height, params, limit, 65, ext, masks);
    const { c, ctx } = makeCanvas(out.width, out.height);
    ctx.putImageData(out, 0, 0);
    const b = await new Promise<Blob>((ok, bad) => c.toBlob((x) => (x ? ok(x) : bad(new Error("JPEG encoding failed."))), fmt, quality / 100));
    return new File([b], filename, { type: fmt });
  };
  const run = async (share: boolean) => {
    if (!blob) return;
    setBusy(true);
    setNote(null);
    try {
      const f = await make();
      if (share) await shareFiles([f]);
      else download(f, filename);
      setNote({ text: t("Exported {name}.", { name: filename }) });
      setSaved(f);
      if (countSaves(1)) setNudge(true);
    } catch (e) {
      setNote({ text: msg(e instanceof Error ? e.message : String(e)), bad: true });
    } finally {
      setBusy(false);
    }
  };
  const canShare = isIOS() && canShareFile(new File([""], "x.jpg", { type: "image/jpeg" }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("Export photo")}
      footer={
        <>
          {canShare && (
            <button type="button" className="btn ghost" disabled={busy} onClick={() => run(true)}>
              {t("Save to Photos")}
            </button>
          )}
          <button type="button" className="btn" disabled={busy || !blob} onClick={() => run(false)}>
            {busy ? t("Rendering full size…") : t("Download")}
          </button>
        </>
      }
    >
      <div className="grid gap-4">
        <fieldset>
          <legend className="text-[13.5px] font-semibold text-ink-2">{t("Format")}</legend>
          <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-[10px] bg-well p-1 text-[13.5px] font-semibold">
            {FORMATS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={fmt === id} onClick={() => setFmt(id)} className={`rounded-lg py-1.5 ${fmt === id ? "bg-panel shadow-sm" : "text-ink-2"}`}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        {fmt !== "image/png" && <Slider2 label={t("Quality")} value={quality} min={60} max={100} onChange={setQuality} />}
        <label className="block text-[13.5px] font-semibold text-ink-2">
          {t("Size")}
          <select value={size} onChange={(e) => setSize(e.target.value as typeof size)} className="mt-1.5 block w-full rounded-[10px] border border-rule bg-well px-2.5 py-2 text-[14.5px] font-normal text-ink">
            <option value="full">{t("Full size")}</option>
            <option value="4096">{t("{n} px on the long side", { n: 4096 })}</option>
            <option value="2048">{t("{n} px on the long side", { n: 2048 })}</option>
            <option value="1080">{t("{n} px on the long side (social)", { n: 1080 })}</option>
          </select>
        </label>
        {raw && !isIOS() && (
          <fieldset>
            <legend className="text-[13.5px] font-semibold text-ink-2">{t("RAW detail")}</legend>
            <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-[10px] bg-well p-1 text-[13.5px] font-semibold">
              {(
                [
                  ["standard", t("Standard")],
                  ["best", t("Best (slower)")],
                ] as const
              ).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={detail === id} onClick={() => setDetail(id)} className={`rounded-lg py-1.5 ${detail === id ? "bg-panel shadow-sm" : "text-ink-2"}`}>
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[12.5px] text-ink-3">{t("Developing a RAW file at full size takes a few seconds, more with Best.")}</p>
          </fieldset>
        )}
        <ul className="space-y-1.5 text-[13px] text-ink-3">
          <li>{t("Your original isn't changed. The export is a new file, in sRGB.")}</li>
          <li>{t("The export carries no metadata: no location, camera details or capture date.")}</li>
          {isIOS() && <li>{t("On iPhone and iPad, exports are at most 4096 px on the long side.")}</li>}
          {isIOS() && raw && <li>{t("On iPhone and iPad, RAW files are developed at half size to stay within memory.")}</li>}
        </ul>
        {note && (
          <p role="status" className={`text-[13.5px] font-semibold ${note.bad ? "text-err" : "text-ok"}`}>
            {note.text}
          </p>
        )}
        <AnimatePresence>{saved && !busy && <SendToStrip key={saved.name + saved.size} files={[saved]} />}</AnimatePresence>
        <AnimatePresence>{nudge && !busy && <TipNudge key="tip" onDone={() => setNudge(false)} />}</AnimatePresence>
      </div>
    </Modal>
  );
}

function Slider2({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="block text-[13.5px] font-semibold text-ink-2">
      <span className="flex justify-between">
        {label} <span className="num font-normal text-ink">{value}%</span>
      </span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(+e.target.value)} className="rd-range mt-1" />
    </label>
  );
}

/** How a RAW file is developed: the choices LibRaw makes before the photo becomes pixels. */
function RawPanel({ dev, busy, onChange, p, set, commit, iso, zoomed, onZoom }: { dev: RawDev; busy: boolean; onChange: (d: RawDev) => void; iso?: number; zoomed: boolean; onZoom: () => void } & PanelProps) {
  const t = useT();
  const seg = <K extends keyof RawDev>(key: K, label: string, opts: [RawDev[K], string][]) => (
    <fieldset className="mb-3">
      <legend className="text-[13.5px] text-ink-2">{label}</legend>
      <div className="mt-1 grid grid-cols-2 gap-1 rounded-[10px] bg-well p-1 text-[13px] font-semibold">
        {opts.map(([v, l]) => (
          <button key={String(v)} type="button" disabled={busy} aria-pressed={dev[key] === v} onClick={() => dev[key] !== v && onChange({ ...dev, [key]: v })} className={`rounded-lg py-1.5 ${dev[key] === v ? "bg-panel shadow-sm" : "text-ink-2"}`}>
            {l}
          </button>
        ))}
      </div>
    </fieldset>
  );
  return (
    <div>
      {seg("wb", t("White balance"), [
        ["camera", t("As shot")],
        ["auto", t("Auto")],
      ])}
      {seg("highlights", t("Highlights"), [
        ["clip", t("Clip")],
        ["recover", t("Recover")],
      ])}
      <p className="text-[12.5px] text-ink-3">{t("Developed on this device in 16 bits. Exposure, Highlights, Shadows, Whites, Blacks, Temperature and Tint work on the sensor data itself, so pulling Highlights down brings back detail a JPEG would clip. Recover rebuilds areas where the sensor itself clipped.")}</p>
      <fieldset className="mt-4 border-t border-rule pt-3">
        <legend className="sr-only">{t("Noise reduction")}</legend>
        <p className="m-0 flex items-baseline justify-between text-[13.5px] font-semibold">
          {t("Noise reduction")}
          {iso ? <span className="text-[12.5px] font-normal text-ink-3">ISO {iso}</span> : null}
        </p>
        <Tip id="nr-high-iso" show={!!iso && iso >= 1600 && !p.noise && !p.colorNoise} className="mt-2">
          {t("A high ISO photo: Colour around 25 clears coloured speckles; add Luminance for grain. Check at 100%.")}
        </Tip>
        <Slider label={t("Luminance")} value={p.noise} min={0} max={100} onChange={(v) => set("noise", v)} onCommit={commit} />
        <Slider label={t("Colour")} value={p.colorNoise} min={0} max={100} onChange={(v) => set("colorNoise", v)} onCommit={commit} />
        <p className="text-[12.5px] text-ink-3">
          {t("Measured on this photo, so the same setting suits low and high ISO. Luminance smooths grain, Colour removes coloured blotches.")}{" "}
          {!zoomed && (
            <button type="button" className="font-semibold text-link hover:underline" onClick={onZoom}>
              {t("See it at 100%")}
            </button>
          )}
        </p>
      </fieldset>
    </div>
  );
}
