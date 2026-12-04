import { useRef, useState } from "react";
import { parseCube, retitle, writeCube } from "../engine/lut";
import { saveLut, useLuts } from "../lib/store";
import { Icon, type IconName } from "../components/icons";
import { PageHead } from "../components/PageHead";
import { k, useT, type PageId } from "../i18n";
import { Link } from "../i18n/link";

const TOOLS: { to: PageId; name: string; blurb: string; icon: IconName }[] = [
  { to: "style", name: k("Copy a style"), blurb: k("Take the colour of a photo you love, or of a before/after pair, as a LUT."), icon: "compare" },
  { to: "lut", name: k("LUT Studio"), blurb: k("Turn a phone-app preset into a LUT and a Lightroom profile."), icon: "lut" },
  { to: "apply", name: k("Apply a LUT"), blurb: k("Put a LUT on a batch of photos and get JPEGs back."), icon: "apply" },
  { to: "profiles", name: k("Camera profiles"), blurb: k("Rebuild a film look profile (.dcp) for your new camera."), icon: "camera" },
  { to: "projects", name: k("My LUTs"), blurb: k("Everything you've made, saved on this device."), icon: "library" },
];

/** A thumbnail of a LUT: a hue/brightness sweep through it. */
export function lutSwatch(cube: string): string {
  const { lut, n } = parseCube(cube);
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 120;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(160, 120);
  for (let y = 0; y < 120; y++)
    for (let x = 0; x < 160; x++) {
      const h = x / 160, v = 1 - y / 120, s = 0.65;
      const f = (k: number) => {
        const kk = (k + h * 6) % 6;
        return v - v * s * Math.max(0, Math.min(kk, 4 - kk, 1));
      };
      const rgb = [f(5), f(3), f(1)].map((q) => Math.round(q * (n - 1)));
      const o = ((rgb[0] * n + rgb[1]) * n + rgb[2]) * 3, i = (y * 160 + x) * 4;
      img.data[i] = lut[o] * 255;
      img.data[i + 1] = lut[o + 1] * 255;
      img.data[i + 2] = lut[o + 2] * 255;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/jpeg", 0.8);
}

export default function Lab() {
  const t = useT();
  const luts = useLuts();
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);

  const importCubes = async (files: FileList) => {
    let ok = 0, bad = 0;
    for (const f of Array.from(files)) {
      try {
        const text = await f.text();
        const { lut, n } = parseCube(text);
        const name = f.name.replace(/\.cube$/i, "");
        // re-written so every saved LUT has the same clean layout
        const cube = retitle(writeCube(Float64Array.from(lut), n, name), name);
        await saveLut({ id: crypto.randomUUID(), name, createdAt: Date.now(), size: n, cube, thumb: lutSwatch(cube), warnings: [], notes: [], source: f.name });
        ok++;
      } catch {
        bad++;
      }
    }
    setMsg({ text: [ok && (ok === 1 ? t("Imported 1 LUT into My LUTs.") : t("Imported {n} LUTs into My LUTs.", { n: ok })), bad && t("{n} files weren't 3D .cube LUTs.", { n: bad })].filter(Boolean).join(" "), bad: !ok });
  };

  return (
    <div>
      <PageHead icon="lut" title={t("LUT & Colour Lab")} blurb={t("Make, copy, apply and convert colour: LUTs, Lightroom profiles and camera profiles.")} />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TOOLS.map((tool) => (
          <li key={tool.to}>
            <Link to={tool.to} className="tool-card h-full">
              <span className="icon-tile">
                <Icon name={tool.icon} size={22} />
              </span>
              <span className="min-w-0">
                <span className="tool-card-name">
                  {t(tool.name)}
                  {tool.to === "projects" && luts ? <span className="ml-1.5 font-normal text-ink-3">({luts.length})</span> : null}
                </span>
                <span className="tool-card-blurb">{t(tool.blurb)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <section className="card mt-6 flex flex-wrap items-center gap-4 p-5" aria-labelledby="imp">
        <div className="min-w-0 flex-1">
          <h2 id="imp" className="m-0 text-[16px] font-bold">
            {t("Bring in your own LUTs")}
          </h2>
          <p className="mt-1 text-[14px] text-ink-2">{t("Import .cube files into My LUTs, then use them in the editor or on a batch of photos.")}</p>
        </div>
        <button type="button" className="btn" onClick={() => input.current?.click()}>
          <Icon name="upload" size={17} />
          {t("Import .cube files")}
        </button>
        <input ref={input} type="file" accept=".cube" multiple className="sr-only" onChange={(e) => (e.target.files?.length && importCubes(e.target.files), (e.target.value = ""))} />
        {msg && (
          <p role="status" className={`w-full text-[14px] font-semibold ${msg.bad ? "text-err" : "text-ok"}`}>
            {msg.text}
          </p>
        )}
      </section>
    </div>
  );
}
