import { useMemo } from "react";
import { BeforeAfter } from "../components/BeforeAfter";
import { demoFilmLut } from "../engine/demo";
import { LEVELS } from "../engine/lut";
import { chartThumb, withLut } from "../lib/chartImage";
import { PROGRESS_URL, STRIP_URL } from "../config";
import { StripLogo } from "../components/StripLogo";
import { Icon, type IconName } from "../components/icons";
import { k, useT, useTn, type PageId } from "../i18n";
import { Link } from "../i18n/link";

const TOOLS: { to: PageId; name: string; blurb: string; icon: IconName }[] = [
  { to: "editor", name: k("Photo Editor"), blurb: k("Edit without touching the original: light, colour, curves, grading, grain, crop."), icon: "edit" },
  { to: "presets", name: k("Preset Studio"), blurb: k("RAWDaddy's looks and your Lightroom presets, on any photo."), icon: "presets" },
  { to: "fuji", name: k("Fuji Studio"), blurb: k("Fujifilm recipes from text, screenshots or X RAW Studio, to Lightroom and LUT."), icon: "film" },
  { to: "style", name: k("Copy a style"), blurb: k("Take the colour and tone of a photo you love, as a LUT."), icon: "compare" },
  { to: "lab", name: k("LUT & Colour Lab"), blurb: k("LUT Studio, Apply a LUT, camera profiles and My LUTs."), icon: "lut" },
  { to: "library", name: k("My Library"), blurb: k("Everything you've made, on this device, with backups."), icon: "library" },
];

const STEPS = [
  { title: k("Save the blank chart"), body: k("15,625 colour patches covering every mix of red, green and blue.") },
  { title: k("Run it through your preset"), body: k("Open it in your phone app, apply the preset at full strength, export at full size.") },
  { title: k("Drop the export back"), body: k("Each patch becomes one point of the LUT. Download a .cube or a Lightroom profile and use it anywhere.") },
];

export function Home() {
  const t = useT();
  const tn = useTn();
  const before = useMemo(() => chartThumb(), []);
  const after = useMemo(() => withLut(before, demoFilmLut(), LEVELS), [before]);

  return (
    <div>
      <section className="grid items-center gap-6 pb-8 pt-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] md:gap-9 md:pt-3">
        <div>
          <h1 className="display m-0 text-[clamp(2.2rem,4.8vw,3.4rem)]">
            {t("Keep the look.")}
            <br />
            <span className="text-ink-3">{t("Take it anywhere.")}</span>
          </h1>
          <p className="mt-3.5 max-w-[46ch] text-[1.1rem] text-ink-2 [text-wrap:pretty]">
            {t("A photography workspace that runs on this device: edit photos, use Lightroom presets and Fujifilm recipes, copy styles as LUTs. Nothing is uploaded and nothing to install.")}
          </p>
          <ul className="chips" aria-label={t("Promises")}>
            <li className="good">{t("Nothing uploaded")}</li>
            <li>{t("Works offline")}</li>
            <li>{t("Free, no account")}</li>
          </ul>
          <div className="mt-7 flex flex-wrap gap-2.5">
            <Link to="editor" className="btn">
              {t("Edit a photo")}
            </Link>
            <Link to="fuji" className="btn ghost">
              {t("Convert a Fuji recipe")}
            </Link>
          </div>
        </div>

        <figure className="card m-0 w-full p-3 sm:p-4 md:max-w-[480px] md:justify-self-end">
          <BeforeAfter
            before={before}
            after={after}
            pixelated
            initial={50}
            label={t("Compare the blank chart with the same chart through a film preset")}
            className="rounded-[12px]"
          />
          <figcaption className="mt-3 px-1 text-[13.5px] text-ink-3">
            {t("The colour chart before and after a faded film preset. Drag to compare.")}
          </figcaption>
        </figure>
      </section>

      <section className="mt-6" aria-labelledby="tools">
        <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="tools" className="m-0 text-[1.25rem] font-bold tracking-[-0.01em]">
            {t("Tools")}
          </h2>
          <span className="text-[0.93rem] text-ink-3">{t("Your look in every app and every camera.")}</span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 sm:gap-3">
          {TOOLS.map((tool) => (
            <Link key={tool.to} to={tool.to} className="tool-card">
              <span className="icon-tile">
                <Icon name={tool.icon} size={22} />
              </span>
              <span className="min-w-0">
                <span className="tool-card-name">{t(tool.name)}</span>
                <span className="tool-card-blurb">{t(tool.blurb)}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-8" aria-labelledby="how">
        <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="how" className="m-0 text-[1.25rem] font-bold tracking-[-0.01em]">
            {t("How LUT Studio works")}
          </h2>
          <span className="text-[0.93rem] text-ink-3">{t("Three steps, about two minutes.")}</span>
        </div>
        <ol className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:gap-3 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="card flex gap-3.5 p-4">
              <span className="icon-tile num text-[15px] font-bold">{i + 1}</span>
              <span className="min-w-0">
                <span className="tool-card-name">{t(s.title)}</span>
                <span className="tool-card-blurb">{t(s.body)}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-8" aria-labelledby="family">
        <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="family" className="m-0 text-[1.25rem] font-bold tracking-[-0.01em]">
            {t("Before you share")}
          </h2>
          <span className="text-[0.93rem] text-ink-3">{t("From the same family of apps.")}</span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(260px,1fr))] sm:gap-3">
          <a href={STRIP_URL} rel="noopener" className="tool-card group">
            <StripLogo size={44} className="-m-0.5 shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:rotate-6 group-hover:scale-105" />
            <span className="min-w-0">
              <span className="tool-card-name">
                StripDaddy <Icon name="external" size={14} className="ml-0.5 inline align-[-1px] text-ink-3" />
              </span>
              <span className="tool-card-blurb">{t("Blur faces and plates, resize and compress before you post. It also takes the location out of photos straight from your phone.")}</span>
            </span>
          </a>
          <a href={PROGRESS_URL} rel="noopener" className="tool-card group">
            <img
              src="/apps/progress.png"
              width={44}
              height={44}
              alt=""
              aria-hidden="true"
              decoding="async"
              className="-m-0.5 shrink-0 rounded-[22%] shadow-[0_1px_2px_rgb(0_0_0/0.18)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-rotate-6 group-hover:scale-105"
            />
            <span className="min-w-0">
              <span className="tool-card-name">
                MacroDaddy Progress <Icon name="external" size={14} className="ml-0.5 inline align-[-1px] text-ink-3" />
              </span>
              <span className="tool-card-blurb">{t("Put your progress photos side by side, years apart, and export a story-ready comparison. On this device.")}</span>
            </span>
          </a>
        </div>
      </section>

      <section className="card mt-10 flex flex-wrap items-center gap-x-7 gap-y-3.5 px-5 py-5">
        <p className="m-0 flex min-w-[260px] flex-1 items-start gap-2.5 text-[0.95rem] text-ink-2">
          <Icon name="shield" size={22} className="mt-0.5 text-ok" />
          <span>
            {tn("{b} Your photos, LUTs and profiles are read and written on this device.", { b: <b className="text-ink">{t("Nothing is uploaded.")}</b> })}
          </span>
        </p>
        <p className="m-0 flex min-w-[260px] flex-1 items-start gap-2.5 text-[0.95rem] text-ink-2">
          <Icon name="wifi" size={22} className="mt-0.5 text-ok" />
          <span>
            {tn("{b} Install it like an app and turn the wifi off.", { b: <b className="text-ink">{t("Works offline.")}</b> })}
          </span>
        </p>
        <Link to="about" className="btn ghost">
          {t("How it works")}
        </Link>
      </section>
    </div>
  );
}
