import { useState } from "react";
import { clearLuts, useLuts, useSettings } from "../lib/store";
import { useInstall } from "../lib/install";
import { PageHead } from "../components/PageHead";
import { LANG_NAME, LOCALES, pathFor, routeFor, useLocale, useT } from "../i18n";
import { useLocation, useNavigate } from "react-router-dom";

function Choice<T extends string | number>({
  name, value, options, onChange,
}: {
  name: string;
  value: T;
  options: { value: T; label: string; hint?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="mt-3 inline-flex flex-wrap gap-[3px] rounded-[10px] border border-rule bg-well p-[3px]">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-[8px] px-4 py-2 text-[14px] font-semibold transition-colors ${
            value === o.value ? "bg-panel text-ink shadow-[var(--shadow-sm),inset_0_0_0_1px_var(--line)]" : "text-ink-2 hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function Settings() {
  const t = useT();
  const locale = useLocale();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [s, set] = useSettings();
  const luts = useLuts();
  const [confirm, setConfirm] = useState(false);
  const inst = useInstall();

  return (
    <div className="max-w-2xl">
      <PageHead icon="settings" section={t("App")} title={t("Settings")} blurb={t("LUT size, saving, language, appearance and the data kept on this device.")} />

      <div className="card divide-y divide-rule px-5 sm:px-6">
        <section className="py-6">
          <h2 className="text-[17px] font-bold">{t("LUT size")}</h2>
          <p className="mt-1 text-[14.5px] text-ink-2">
            {t("Points per side of the .cube. 33 suits almost everything. 65 is smoother but some apps reject it; 17 is for apps with small limits. Lightroom profiles always use up to 32.")}
          </p>
          <Choice
            name={t("LUT size")}
            value={s.cubeSize}
            onChange={(v) => set({ cubeSize: v })}
            options={[{ value: 17, label: "17" }, { value: 33, label: "33" }, { value: 65, label: "65" }]}
          />
        </section>

        <section className="py-6">
          <h2 className="text-[17px] font-bold">{t("Save new LUTs to My LUTs")}</h2>
          <p className="mt-1 text-[14.5px] text-ink-2">{t("Keep every LUT you make on this device automatically.")}</p>
          <Choice
            name={t("Save automatically")}
            value={s.autoSave ? "on" : "off"}
            onChange={(v) => set({ autoSave: v === "on" })}
            options={[{ value: "on", label: t("Automatically") }, { value: "off", label: t("Only when I ask") }]}
          />
        </section>

        <section className="py-6">
          <h2 className="text-[17px] font-bold">{t("Language")}</h2>
          <Choice
            name={t("Language")}
            value={locale}
            onChange={(l) => nav(pathFor(routeFor(pathname).page ?? "settings", l))}
            options={LOCALES.map((l) => ({ value: l, label: LANG_NAME[l] }))}
          />
        </section>

        <section className="py-6">
          <h2 className="text-[17px] font-bold">{t("Appearance")}</h2>
          <p className="mt-1 text-[14.5px] text-ink-2">
            {t("Both themes sit on near-neutral grey, so the interface never tints how you judge colour.")}
          </p>
          <Choice
            name={t("Appearance")}
            value={s.theme}
            onChange={(v) => set({ theme: v })}
            options={[
              { value: "system", label: t("Match my device") },
              { value: "light", label: t("Light") },
              { value: "dark", label: t("Dark") },
            ]}
          />
        </section>

        <section className="py-6">
          <h2 className="text-[17px] font-bold">{t("Install the app")}</h2>
          <p className="mt-1 text-[14.5px] text-ink-2">
            {inst.mode === "installed"
              ? t("Installed. RAWDaddy opens like any other app and works offline.")
              : inst.mode === "ios"
                ? t("In Safari, tap the Share button, then Add to Home Screen. It then opens like an app and works offline.")
                : inst.mode === "prompt"
                  ? t("Put RAWDaddy on your home screen or dock. It opens like any other app and works offline.")
                  : t("Use your browser's menu: Install app, or Add to Home Screen. It then works offline.")}
          </p>
          {inst.mode === "prompt" && (
            <button
              type="button"
              onClick={inst.install}
              className="btn sm mt-3"
            >
              {t("Install RAWDaddy")}
            </button>
          )}
        </section>

        <section className="py-6">
          <h2 className="text-[17px] font-bold">{t("Stored data")}</h2>
          <p className="mt-1 text-[14.5px] text-ink-2">
            {luts === null ? t("Checking…") : luts.length === 1 ? t("1 LUT saved in this browser.") : t("{n} LUTs saved in this browser.", { n: luts.length })}{" "}
            {t("Images you drop in are never stored or uploaded.")}
          </p>
          {confirm ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span className="text-[14px]">{t("Delete every saved LUT? This can't be undone.")}</span>
              <button
                type="button"
                onClick={async () => {
                  await clearLuts();
                  setConfirm(false);
                }}
                className="rounded-xl border border-err px-4 py-2 text-[14px] font-semibold text-err hover:bg-panel"
              >
                {t("Delete all")}
              </button>
              <button type="button" onClick={() => setConfirm(false)} className="text-[14px] text-ink-3 hover:underline">
                {t("Cancel")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!luts?.length}
              onClick={() => setConfirm(true)}
              className="btn ghost sm mt-3"
            >
              {t("Delete all saved LUTs")}
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
