import { useEffect, useRef, useState } from "react";
import { parseCube } from "../engine/lut";
import { useT } from "../i18n";
import { Link } from "../i18n/link";
import { canShareCubes, cubeFile, exportLut, shareFiles, type LutFormat, type LutSource } from "../lib/exportLut";
import { download } from "../lib/store";
import { Icon } from "./icons";
import { LutPreview } from "./LutPreview";
import { RecipeCard } from "./RecipeCard";
import { Strength } from "./Strength";

const btnPrimary = "btn sm";
const btnGhost = "btn ghost sm";
const linkBtn = "inline-flex min-h-9 items-center gap-1.5 text-[14px] font-semibold text-ink-2 underline decoration-[var(--line-strong)] underline-offset-4 hover:text-ink hover:decoration-current";

/**
 * Everything you can do with a finished LUT, in one place: strength, the two downloads people
 * want most (.cube, Lightroom profile), other formats, preview, recipe, apply to photos, share.
 */
export function LutActions({
  id,
  source,
  onStrength,
  savedId,
}: {
  id: string;
  source: LutSource;
  onStrength: (s: number) => void;
  /** set when the LUT is in My LUTs, so it can be applied to photos */
  savedId?: string;
}) {
  const t = useT();
  const [panel, setPanel] = useState<"preview" | "recipe" | null>(null);
  const [busy, setBusy] = useState<LutFormat | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const parsed = source.lut && source.n ? { lut: source.lut, n: source.n } : panel ? parseCube(source.cube) : null;

  const get = async (format: LutFormat) => {
    setMsg(null);
    setBusy(format);
    try {
      const f = await exportLut(source, format);
      download(new Blob([f.data as BlobPart], { type: f.type }), f.filename);
    } catch (e) {
      setMsg(t("Couldn't make that file: {why}", { why: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };

  const toggle = (p: "preview" | "recipe") => setPanel((x) => (x === p ? null : p));
  // the formats menu closes once a format is picked, on a click elsewhere, or with Escape
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => menu.current?.removeAttribute("open");
  useEffect(() => {
    const off = (e: Event) => menu.current?.open && !(e.target instanceof Node && menu.current.contains(e.target)) && close();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("click", off);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("click", off);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  return (
    <div className="mt-4">
      <Strength id={`s-${id}`} value={source.strength} onChange={onStrength} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={btnPrimary} onClick={() => get("cube")} disabled={!!busy}>
          <Icon name="download" size={17} />
          {t("Download .cube")}
        </button>
        <button type="button" className={btnGhost} onClick={() => get("xmp")} disabled={!!busy}>
          {busy === "xmp" ? t("Making…") : t("Lightroom profile")}
        </button>
        <details ref={menu} className="relative">
          <summary className={`${btnGhost} list-none marker:hidden [&::-webkit-details-marker]:hidden`}>
            {t("Other formats")}
          </summary>
          <div className="card absolute left-0 z-10 mt-1.5 grid min-w-60 gap-0.5 p-1.5 shadow-[var(--shadow-lg)]">
            <button type="button" className="rounded-[10px] px-3 py-2 text-left hover:bg-well" onClick={() => (close(), get("3dl"))}>
              <span className="block text-[14px] font-semibold">.3dl</span>
              <span className="block text-[12.5px] text-ink-3">{t("Resolve, Nuke, cameras and monitors")}</span>
            </button>
            <button type="button" className="rounded-[10px] px-3 py-2 text-left hover:bg-well" onClick={() => (close(), get("hald"))}>
              <span className="block text-[14px] font-semibold">{t("HALD image (.png)")}</span>
              <span className="block text-[12.5px] text-ink-3">{t("Affinity Photo, GIMP, darktable, RawTherapee")}</span>
            </button>
          </div>
        </details>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
        <button type="button" className={linkBtn} aria-expanded={panel === "preview"} onClick={() => toggle("preview")}>
          {panel === "preview" ? t("Hide preview") : t("Preview")}
        </button>
        <button type="button" className={linkBtn} aria-expanded={panel === "recipe"} onClick={() => toggle("recipe")}>
          {panel === "recipe" ? t("Hide Fujifilm recipe") : t("Fujifilm recipe")}
        </button>
        {savedId && (
          <Link to="apply" search={`?lut=${encodeURIComponent(savedId)}`} className={linkBtn}>
            {t("Apply to photos")}
          </Link>
        )}
        {canShareCubes() && (
          <button
            type="button"
            className={linkBtn}
            onClick={async () => {
              setMsg(null);
              try {
                const f = await exportLut(source, "cube");
                await shareFiles([cubeFile(new TextDecoder().decode(f.data), f.filename)], source.name);
              } catch {
                setMsg(t("Couldn't open the share sheet. Use Download instead."));
              }
            }}
          >
            {t("Share")}
          </button>
        )}
      </div>
      {msg && <p className="mt-2 text-[13.5px] text-err">{msg}</p>}
      {panel === "preview" && parsed && <LutPreview lut={parsed.lut} n={parsed.n} strength={source.strength} />}
      {panel === "recipe" && parsed && <RecipeCard lut={parsed.lut} n={parsed.n} />}
    </div>
  );
}
