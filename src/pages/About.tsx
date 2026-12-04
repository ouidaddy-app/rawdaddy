import { APP_NAME, COPYRIGHT_YEAR, DONATE_URL, OWNER, REPO_URL, STRIP_URL, UPSTREAM_URL } from "../config";
import { PageHead } from "../components/PageHead";
import { Icon } from "../components/icons";
import { openTip } from "../lib/tip";
import { useT, useTn } from "../i18n";

const XMP_URL = "https://github.com/michelerenzullo/XMPconverter";

export default function About() {
  const t = useT();
  const tn = useTn();
  const a = (href: string, text: string, rel = "noreferrer") => (
    <a href={href} className="text-ink underline underline-offset-2" target="_blank" rel={rel}>
      {text}
    </a>
  );
  return (
    <div className="max-w-[62ch]">
      <PageHead icon="info" section={t("App")} title={t("About")} blurb={t("Free photo tools that run on your device.")} />
      <div className="space-y-5 text-[16px] leading-relaxed text-ink-2">
        <p>
          {t("{app} is a photography workspace: a photo editor, Lightroom presets, Fujifilm recipes, copying a style as a LUT, and Lightroom camera profiles for new camera bodies. It runs entirely in your browser. Your images are read on this device and never uploaded; there's no account and nothing to pay.", { app: APP_NAME })}
        </p>
        <p>
          {tn("It's built on {es}, a desktop app by wrkxflw. Both engines are ports of its code: the LUT engine gives the same .cube files to six decimal places, and the profile converter writes byte-identical profiles from the same look table.", {
            es: a(UPSTREAM_URL, "Extra Sauce"),
          })}
        </p>
        <p>
          {tn("The Lightroom profile (.xmp) format follows {xmp} by Michele Renzullo.", { xmp: a(XMP_URL, "XMPconverter") })}
        </p>
        <p>
          {tn("Fujifilm recipes are ported from Fuji Recipe Converter (MIT). Screenshots are read on this device with {tess}. The before-and-after mode of Copy a style follows {mls}. Full notices are in the source code.", {
            tess: a("https://github.com/naptha/tesseract.js", "Tesseract.js"),
            mls: a("https://github.com/OpusGang/MLSColorTransfer", "MLSColorTransfer"),
          })}
        </p>
        <p>
          {tn("RAW files are developed on this device with {libraw}, compiled to WebAssembly.", { libraw: a("https://www.libraw.org", "LibRaw") })}
        </p>
        <p>
          {tn("Like Extra Sauce, {app} is free software under the GNU General Public License v3. You can read, change and share {source}.", {
            app: APP_NAME,
            source: a(REPO_URL, t("its source code")),
          })}
        </p>
        <p className="text-[14px] text-ink-3">{tn("© {year} {owner}. Free software under the GPL-3.0 — keep it open, keep the credit.", { year: COPYRIGHT_YEAR, owner: OWNER })}</p>
        {DONATE_URL && (
          <div className="flex flex-col items-start gap-3 rounded-[var(--radius-card,18px)] border border-[var(--accent-edge)] bg-[var(--accent-tint)] p-4 text-ink sm:flex-row sm:items-center">
            <Icon name="coffee" size={28} className="shrink-0 text-[var(--link)]" />
            <p className="m-0 flex-1 text-[15px] leading-relaxed">
              {t("{app} is free, with no ads and no account, and it stays that way. If it saves you time, a tip pays for hosting and the hours that go into it.", { app: APP_NAME })}
            </p>
            <button type="button" className="btn sm shrink-0" onClick={openTip}>
              <Icon name="heart" size={17} />
              {t("Tip {app}", { app: APP_NAME })}
            </button>
          </div>
        )}
        <p>
          {tn("To remove location, camera and date details from photos before sharing them, use its sister tool {strip}.", {
            strip: a(STRIP_URL, "StripDaddy", "noopener"),
          })}
        </p>
        <p className="text-[14px] text-ink-3">
          {t("Install it from your browser's menu (Add to Home Screen on iPhone, Install app on Chrome) and it works offline.")}
        </p>
      </div>
    </div>
  );
}
