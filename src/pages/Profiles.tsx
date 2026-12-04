import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { readDcp, str } from "../engine/dcp/file";
import { validateProfile, writeProfile, type LookSource } from "../engine/dcp/output";
import { closestSource, parseStdName, safeFilename } from "../engine/dcp/cameras";
import { analyseLook, overall } from "../lib/dcpClient";
import { download } from "../lib/store";
import { today, zipFiles } from "../lib/exportLut";
import { PageHead } from "../components/PageHead";
import { canRemember, forgetStdFolder, openRememberedStdFolder, pickStdFolder, rememberedStdFolder, type PickResult, type Remembered } from "../lib/stdFolder";
import { useMsg, useT, useTn, type T } from "../i18n";

/* ---------- types ---------- */

type Look = { name: string; versions: Map<string, File> }; // camera -> file
type Std = { model: string; file: File; v2: boolean };
type LogKind = "info" | "check" | "ok" | "skip" | "error";
type LogLine = { id: string; kind: LogKind; title: string; detail?: string; progress?: number; accuracy?: LookSource["accuracy"] };
type Result = { id: string; look: string; camera: string; from: string; filename: string; data: Uint8Array };

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const isDcp = (f: File) => /\.dcp$/i.test(f.name);
const grade = (de: number, t: T) => (de < 1.5 ? t("Excellent") : de < 3 ? t("Good") : t("Rough"));
const TARGETS_KEY = "rd.targets";

function loadTargets(): string[] {
  try {
    return JSON.parse(localStorage.getItem(TARGETS_KEY) ?? "[]");
  } catch {
    return [];
  }
}

/** Hidden file input; `folder` lets people pick a whole folder (webkitdirectory). */
function useFilePicker(onFiles: (files: File[]) => void, folder = false) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (folder && ref.current) ref.current.setAttribute("webkitdirectory", "");
  }, [folder]);
  const input = (
    <input
      ref={ref}
      type="file"
      multiple
      accept={folder ? undefined : ".dcp"}
      className="sr-only"
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (files.length) onFiles(files);
      }}
    />
  );
  return { open: () => ref.current?.click(), input };
}

const btnPrimary = "btn";
const btnSecondary = "btn ghost";

function Status({ notice, step }: { notice: { text: string; bad?: boolean; step: number } | null; step: number }) {
  return (
    <p role="status" className={`mt-3 min-h-0 text-[14px] ${notice?.bad ? "text-err" : "text-ok"}`}>
      {notice?.step === step ? notice.text : ""}
    </p>
  );
}

function Step({ n, title, children, aside, done }: { n: number; title: string; children: React.ReactNode; aside?: React.ReactNode; done?: boolean }) {
  return (
    <section className="card mt-3 p-5 sm:p-6" aria-labelledby={`step-${n}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id={`step-${n}`} className="wide flex items-center text-xl">
          <span
            className={`num mr-3 inline-grid h-7 w-7 place-items-center rounded-full text-[14px] transition-colors ${done ? "bg-action text-action-ink" : "border border-rule-strong text-ink-3"}`}
            aria-hidden
          >
            {done ? "✓" : n}
          </span>
          {title}
        </h2>
        {aside}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/* ---------- page ---------- */

export default function Profiles() {
  const t = useT();
  const tn = useTn();
  const msg = useMsg();
  const [remembered, setRemembered] = useState<Remembered | null>(null);
  const [looks, setLooks] = useState<Map<string, Look>>(new Map());
  const [stds, setStds] = useState<Map<string, Std>>(new Map()); // norm(model) -> std
  const [notice, setNotice] = useState<{ text: string; bad?: boolean; step: 1 | 2 } | null>(null);
  const [targets, setTargets] = useState<Set<string>>(() => new Set(loadTargets()));
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("");
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [progress, setProgress] = useState(0);
  const [finished, setFinished] = useState<{ made: number; skipped: number; failed: number } | null>(null);

  // the Adobe Standard folder from an earlier visit: load it straight away if the browser still allows it
  useEffect(() => {
    let live = true;
    rememberedStdFolder().then(async (r) => {
      if (!live || !r) return;
      setRemembered(r);
      if (r.state === "granted") takeFolder(await openRememberedStdFolder(), true);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(TARGETS_KEY, JSON.stringify([...targets]));
    } catch {
      /* private mode */
    }
  }, [targets]);

  /* ----- adding files ----- */

  const addStdFiles = async (files: File[], quiet = false) => {
    const next = new Map(stds);
    let added = 0, skipped = 0;
    for (const f of files.filter(isDcp)) {
      let parsed = parseStdName(f.name);
      if (!parsed) {
        // a renamed file: trust what's inside it
        try {
          const info = readDcp(new Uint8Array(await f.arrayBuffer())).info;
          const model = str(info.UniqueCameraModel), name = str(info.ProfileName) ?? "";
          if (model && /adobe standard/i.test(name)) parsed = { model, v2: /v2/i.test(name) };
        } catch {
          /* not a profile */
        }
      }
      if (!parsed) {
        skipped++;
        continue;
      }
      const key = norm(parsed.model);
      const have = next.get(key);
      // keep the original version where both exist, like Extra Sauce
      if (!have || (have.v2 && !parsed.v2)) {
        next.set(key, { model: parsed.model, file: f, v2: parsed.v2 });
        added++;
      }
    }
    setStds(next);
    if (!quiet) {
      setNotice(
        // on success the count under step 2 says it all
        added
          ? null
          : { text: skipped ? t("None of those are Adobe Standard profiles.") : t("Those cameras are already added."), bad: !!skipped, step: 2 },
      );
    }
    return added;
  };

  const addLookFiles = async (files: File[]) => {
    const dcps = files.filter(isDcp);
    const next = new Map(looks);
    const stdFiles: File[] = [];
    let versions = 0, dupes = 0, bad = 0;
    for (const f of dcps) {
      if (parseStdName(f.name)) {
        stdFiles.push(f);
        continue;
      }
      try {
        const info = readDcp(new Uint8Array(await f.arrayBuffer())).info;
        const name = str(info.ProfileName), cam = str(info.UniqueCameraModel);
        if (!name || !cam) {
          bad++;
          continue;
        }
        if (/^adobe standard/i.test(name)) {
          stdFiles.push(f);
          continue;
        }
        const look = next.get(name) ?? { name, versions: new Map() };
        if (look.versions.has(cam)) dupes++;
        else {
          look.versions = new Map(look.versions).set(cam, f);
          versions++;
        }
        next.set(name, look);
      } catch {
        bad++;
      }
    }
    setLooks(next);
    const movedStd = stdFiles.length ? await addStdFiles(stdFiles, true) : 0;
    const parts = [
      versions && (versions === 1 ? t("Added 1 look version.") : t("Added {n} look versions.", { n: versions })),
      movedStd && (movedStd === 1 ? t("1 Adobe Standard profile was moved to step 2.") : t("{n} Adobe Standard profiles were moved to step 2.", { n: movedStd })),
      dupes && t("{n} already added.", { n: dupes }),
      bad && (bad === 1 ? t("1 file isn't a camera profile.") : t("{n} files aren't camera profiles.", { n: bad })),
      !dcps.length && t("There were no .dcp files in that selection."),
    ].filter(Boolean);
    setNotice({ text: parts.join(" "), bad: !versions && !movedStd, step: 1 });
  };

  const lookPicker = useFilePicker(addLookFiles);
  const lookFolder = useFilePicker(addLookFiles, true);
  const stdFolder = useFilePicker((f) => addStdFiles(f), true);

  /** Files from a remembered or newly picked folder. */
  async function takeFolder(r: PickResult, quiet = false) {
    if ("error" in r) {
      if (r.error === "blocked") {
        setNotice({ text: t("This browser won't open that folder directly. Use Add files: open the folder, select all (⌘A or Ctrl+A) and choose Open."), bad: true, step: 2 });
      } else if (r.error === "failed" && !quiet) {
        setNotice({ text: t("Couldn't read that folder. Choose it again."), bad: true, step: 2 });
        setRemembered(null);
      }
      return;
    }
    setRemembered({ name: r.name, state: "granted" });
    await addStdFiles(r.files, quiet);
  }
  const chooseStdFolder = async () => (canRemember() ? takeFolder(await pickStdFolder()) : stdFolder.open());
  const stdPicker = useFilePicker((f) => addStdFiles(f));

  /* ----- derived ----- */

  const stdFor = (cam: string) => stds.get(norm(cam));
  const lookList = [...looks.values()].sort((a, b) => a.name.localeCompare(b.name));
  const usable = (l: Look) => [...l.versions.keys()].filter((c) => stdFor(c));
  const ready = lookList.filter((l) => usable(l).length);
  const cameras = useMemo(() => [...stds.values()].map((s) => s.model).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })), [stds]);
  const shown = cameras.filter((c) => !query || norm(c).includes(norm(query)));
  const chosen = cameras.filter((c) => targets.has(c));
  const versionCams = [...new Set(lookList.flatMap((l) => [...l.versions.keys()]))].sort();
  const missing = [...new Set(lookList.flatMap((l) => [...l.versions.keys()]).filter((c) => !stdFor(c)))];

  const toggle = (c: string) =>
    setTargets((t) => {
      const n = new Set(t);
      if (n.has(c)) n.delete(c);
      else n.add(c);
      return n;
    });

  /* ----- converting (Extra Sauce's _convert, in the browser) ----- */

  const convert = async () => {
    setRunning(true);
    setLog([]);
    setResults([]);
    setFinished(null);
    setProgress(0);
    const push = (l: Omit<LogLine, "id">) => {
      const id = crypto.randomUUID();
      setLog((x) => [...x, { ...l, id }]);
      return id;
    };
    const patchLine = (id: string, p: Partial<LogLine>) => setLog((x) => x.map((l) => (l.id === id ? { ...l, ...p } : l)));
    const pick = (l: Look, target: string) => {
      const u = usable(l);
      return source && u.includes(source) ? source : closestSource(target, u);
    };
    const plans = ready.map((l) => {
      const plan = new Map<string, string>();
      for (const t of chosen) if (!l.versions.has(t)) plan.set(t, pick(l, t));
      return plan;
    });
    const total = Math.max(1, plans.reduce((n, p) => n + new Set(p.values()).size + chosen.length, 0));
    let step = 0, made = 0, skipped = 0, failed = 0;
    const out: Result[] = [];

    for (let li = 0; li < ready.length; li++) {
      const look = ready[li], plan = plans[li];
      const srcs = new Map<string, LookSource>();
      for (const cam of [...new Set(plan.values())].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))) {
        const id = push({ kind: "info", title: t("Analysing {look}", { look: look.name }), detail: t("the version made for {camera}", { camera: cam }), progress: 0 });
        try {
          const lookBytes = new Uint8Array(await look.versions.get(cam)!.arrayBuffer());
          const stdBytes = new Uint8Array(await stdFor(cam)!.file.arrayBuffer());
          const base = step;
          const src = await analyseLook(lookBytes, stdBytes, (stage, f) => {
            const o = overall(stage, f);
            patchLine(id, { progress: o });
            setProgress((base + o) / total);
          });
          srcs.set(cam, src);
          patchLine(id, {
            kind: "check",
            title: t("{look}: accuracy check {de} ΔE · {grade}", { look: look.name, de: src.accuracy.mean.toFixed(1), grade: grade(src.accuracy.mean, t) }),
            detail: t("the version made for {camera} · 95% of colours within {de} ΔE", { camera: cam, de: src.accuracy.p95.toFixed(1) }),
            progress: undefined,
            accuracy: src.accuracy,
          });
        } catch (e) {
          patchLine(id, { kind: "error", title: t("Couldn't analyse {look} ({camera})", { look: look.name, camera: cam }), detail: msg(e instanceof Error ? e.message : String(e)), progress: undefined });
          failed++;
        }
        step++;
        setProgress(step / total);
      }
      for (const cam of chosen) {
        const src = srcs.get(plan.get(cam) ?? "");
        if (look.versions.has(cam)) {
          push({ kind: "skip", title: cam, detail: t("{look}: the pack already has a version for this camera", { look: look.name }) });
          skipped++;
        } else if (!src) {
          failed++;
        } else {
          try {
            const stdBytes = new Uint8Array(await stdFor(cam)!.file.arrayBuffer());
            const data = writeProfile(src, stdBytes);
            const inside = str(readDcp(stdBytes).info.UniqueCameraModel) ?? cam;
            const problems = validateProfile(data, { camera: inside, name: src.name });
            if (problems.length) throw new Error(problems.join(" "));
            const filename = safeFilename(`${cam} ${look.name}.dcp`);
            const r = { id: crypto.randomUUID(), look: look.name, camera: cam, from: src.camera, filename, data };
            out.push(r);
            setResults([...out]);
            push({ kind: "ok", title: cam, detail: t("{look} · from the {camera} version", { look: src.name, camera: src.camera }) });
            made++;
          } catch (e) {
            push({ kind: "error", title: cam, detail: msg(e instanceof Error ? e.message : String(e)) });
            failed++;
          }
        }
        step++;
        setProgress(step / total);
      }
    }
    setProgress(1);
    setFinished({ made, skipped, failed });
    setRunning(false);
  };


  const canConvert = !running && ready.length > 0 && chosen.length > 0;
  const convertLabel = running
    ? t("Converting…")
    : ready.length > 1
      ? chosen.length === 1
        ? t("Convert {n} looks for 1 camera", { n: ready.length })
        : chosen.length
          ? t("Convert {n} looks for {c} cameras", { n: ready.length, c: chosen.length })
          : t("Convert {n} looks", { n: ready.length })
      : chosen.length === 1
        ? t("Convert the look for 1 camera")
        : chosen.length
          ? t("Convert the look for {c} cameras", { c: chosen.length })
          : t("Convert the look");

  return (
    <div>
      <PageHead icon="camera" title={t("Camera profiles")} blurb={t("Use your film look profiles on a new camera.")} />
      <p className="mt-0 max-w-[62ch] text-[16px] leading-relaxed text-ink-2">
        {t("New camera, and Lightroom says your film look's camera profile is missing? Rebuild the look profile (.dcp) for the new body, like a film pack that stopped at your old one. The converted profile keeps its original name, so presets that ask for it work again.")}
      </p>
      <p className="mt-3 max-w-[62ch] text-[14px] text-ink-3 pointer-coarse:text-ink-2">
        {t("Use this on the computer where Lightroom Classic or Camera Raw is installed: it needs Adobe's profiles from there. Everything runs in this browser; no profile is uploaded.")}
      </p>

      <div className="mt-6">
        <Step
          n={1}
          title={t("Add your looks")}
          done={lookList.length > 0}
          aside={
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`${btnPrimary} sm`} onClick={lookPicker.open} disabled={running}>
                {t("Add look profiles")}
              </button>
              <button type="button" className={`${btnSecondary} sm`} onClick={lookFolder.open} disabled={running}>
                {t("Add a folder")}
              </button>
              {lookPicker.input}
              {lookFolder.input}
            </div>
          }
        >
          <p className="max-w-[62ch] text-[14.5px] text-ink-2">
            {t("The .dcp files of the look you want on a new camera. If the pack has versions for several cameras, add them all: each new camera is built from the closest match.")}
          </p>
          <Status notice={notice} step={1} />
          {lookList.length > 0 && (
            <ul className="mt-4 divide-y divide-rule card">
              <AnimatePresence initial={false}>
                {lookList.map((l) => {
                  const u = usable(l);
                  return (
                    <m.li
                      key={l.name}
                      layout
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, transition: { duration: 0.12 } }}
                      className="flex items-start gap-3 px-4 py-3"
                    >
                      <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${u.length ? "bg-ok" : "border-2 border-warn"}`} aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold">{l.name}</p>
                        <p className="text-[13.5px] text-ink-2">
                          {t("Made for {cameras}", { cameras: [...l.versions.keys()].join(", ") })}
                          {!u.length && <span className="text-warn"> · {t("needs the Adobe Standard profile for one of these (step 2)")}</span>}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={running}
                        aria-label={t("Remove {name}", { name: l.name })}
                        onClick={() =>
                          setLooks((x) => {
                            const n = new Map(x);
                            n.delete(l.name);
                            return n;
                          })
                        }
                        className="h-9 w-9 shrink-0 rounded-[10px] text-ink-3 hover:bg-well hover:text-ink disabled:opacity-40"
                      >
                        ✕
                      </button>
                    </m.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          )}
        </Step>

        <Step
          n={2}
          title={t("Add Adobe Standard profiles")}
          done={stds.size > 0}
          aside={
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`${btnPrimary} sm`} onClick={chooseStdFolder} disabled={running}>
                {t("Choose the folder")}
              </button>
              <button type="button" className={`${btnSecondary} sm`} onClick={stdPicker.open} disabled={running}>
                {t("Add files")}
              </button>
              {stdFolder.input}
              {stdPicker.input}
            </div>
          }
        >
          {remembered && stds.size === 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-rule bg-well px-4 py-3">
              <p className="min-w-0 flex-1 text-[14.5px]">
                {tn("Last time you used the {folder} folder.", { folder: <strong>{remembered.name}</strong> })}
              </p>
              <button type="button" className="btn sm" disabled={running} onClick={async () => takeFolder(await openRememberedStdFolder())}>
                {t("Use it again")}
              </button>
              <button
                type="button"
                className="min-h-9 text-[14px] text-ink-3 hover:text-ink hover:underline"
                onClick={async () => {
                  await forgetStdFolder();
                  setRemembered(null);
                }}
              >
                {t("Forget it")}
              </button>
            </div>
          )}
          <p className="max-w-[62ch] text-[14.5px] text-ink-2">
            {t("The look is measured against Adobe Standard for its own camera, then laid over Adobe Standard for each new one. They come with Lightroom Classic and Camera Raw. Choose the whole folder:")}
          </p>
          <dl className="mt-3 grid max-w-3xl gap-x-4 gap-y-1 text-[13.5px] sm:grid-cols-[auto_1fr]">
            <dt className="font-semibold text-ink-2">Mac</dt>
            <dd className="text-ink">
              <PathCopy path="/Library/Application Support/Adobe/CameraRaw/CameraProfiles/Adobe Standard" />
              <span className="block text-ink-3">{t("In the folder picker, press ⇧⌘G and paste that path.")}</span>
            </dd>
            <dt className="mt-2 font-semibold text-ink-2 sm:mt-0">Windows</dt>
            <dd className="mt-0 text-ink">
              <PathCopy path="C:\ProgramData\Adobe\CameraRaw\CameraProfiles\Adobe Standard" />
              <span className="block text-ink-3">{t("In the folder picker, paste that path in the address bar.")}</span>
            </dd>
          </dl>
          <p className="mt-3 text-[13.5px] text-ink-3">
            {canRemember()
              ? t("This browser remembers the folder, so next time it's one click. It reads the file names now and only opens the profiles a conversion needs.")
              : t("Your browser may ask to confirm reading the folder. It reads the file names now and only opens the profiles a conversion needs.")}
          </p>
          <Status notice={notice} step={2} />
          {stds.size > 0 && (
            <p className="mt-3 text-[14px]">
              <span className="font-semibold text-ok">
                {stds.size === 1 ? t("1 camera with an Adobe Standard profile.") : t("{n} cameras with Adobe Standard profiles.", { n: stds.size })}
              </span>
              {missing.length > 0 && <span className="text-warn"> {t("Missing for: {cameras}.", { cameras: missing.join(", ") })}</span>}
            </p>
          )}
        </Step>

        <Step
          n={3}
          title={t("Pick the new cameras")}
          done={chosen.length > 0}
          aside={chosen.length > 0 && <span className="text-[14px] text-ink-2">{t("{n} chosen", { n: chosen.length })}</span>}
        >
          {!cameras.length ? (
            <p className="text-[14.5px] text-ink-3">{t("The cameras appear here once step 2 is done.")}</p>
          ) : (
            <>
              <label className="sr-only" htmlFor="cam-search">{t("Search cameras")}</label>
              <input
                id="cam-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Search, e.g. X-T5 or Z 8")}
                className="w-full max-w-md rounded-xl border border-rule bg-well px-3 py-2.5 text-[15px] placeholder:text-ink-3 focus:border-ink-3 focus:outline-none"
              />
              {chosen.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {chosen.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => toggle(c)}
                      className="rounded-full border border-ink-3 bg-panel px-3 py-1 text-[13.5px] font-semibold hover:border-err"
                      aria-label={t("Remove {name}", { name: c })}
                    >
                      {c} <span className="text-ink-3">✕</span>
                    </button>
                  ))}
                </div>
              )}
              <ul className="mt-3 grid max-h-72 grid-cols-1 gap-x-6 overflow-y-auto rounded-xl border border-rule bg-well p-2 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map((c) => {
                  const own = lookList.some((l) => l.versions.has(c));
                  return (
                    <li key={c}>
                      <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-[14.5px] hover:bg-panel">
                        <input type="checkbox" checked={targets.has(c)} onChange={() => toggle(c)} className="h-4 w-4 accent-[var(--link)]" />
                        <span className="min-w-0 truncate">{c}</span>
                        {own && <span className="shrink-0 text-[12px] text-ink-3">{t("has the look")}</span>}
                      </label>
                    </li>
                  );
                })}
                {!shown.length && <li className="px-2 py-1.5 text-[14px] text-ink-3">{t("No camera matches “{q}”.", { q: query })}</li>}
              </ul>
              {versionCams.length > 1 && (
                <div className="mt-4 flex flex-wrap items-center gap-3 text-[14px]">
                  <label htmlFor="source" className="font-semibold text-ink-2">
                    {t("Convert from the version made for")}
                  </label>
                  <select
                    id="source"
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    className="rounded-xl border border-rule bg-well px-2 py-1.5"
                  >
                    <option value="">{t("The closest match (recommended)")}</option>
                    {versionCams.filter((c) => stdFor(c)).map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}
        </Step>

        <section className="border-t border-rule py-8" aria-labelledby="go">
          <h2 id="go" className="sr-only">{t("Convert")}</h2>
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" className={`${btnPrimary} px-6 py-3 text-[15px]`} disabled={!canConvert} onClick={convert}>
              {convertLabel}
            </button>
            {!canConvert && !running && (
              <span className="text-[14px] text-ink-3">
                {!lookList.length
                  ? t("Start with step 1: add a look.")
                  : !ready.length
                    ? t("Step 2: add the Adobe Standard profile for the camera the look was made for.")
                    : t("Step 3: pick at least one new camera.")}
              </span>
            )}
          </div>

          {(running || log.length > 0) && (
            <div className="mt-6">
              <div className="h-1.5 overflow-hidden rounded-full bg-well" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label={t("Conversion progress")}>
                <m.div
                  className="h-full origin-left rounded-full bg-action"
                  initial={false}
                  animate={{ scaleX: progress }}
                  transition={{ type: "spring", stiffness: 140, damping: 26 }}
                />
              </div>
              <ul className="mt-4 space-y-2" aria-live="polite">
                <AnimatePresence initial={false}>
                  {log.map((l) => (
                    <m.li
                      key={l.id}
                      layout="position"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22, ease: [0.25, 0.1, 0.25, 1] }}
                      className="flex gap-3 text-[14.5px]"
                    >
                      <LogIcon kind={l.kind} />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{l.title}</p>
                        {l.detail && <p className="text-[13.5px] text-ink-2">{l.detail}</p>}
                        {l.progress !== undefined && (
                          <p className="num text-[13px] text-ink-3">
                            {l.progress < 0.45 ? t("Inverting Adobe Standard's calibration") : l.progress < 0.95 ? t("Fitting the new look table") : t("Checking accuracy")}
                            {" · "}
                            {Math.round(l.progress * 100)}%
                          </p>
                        )}
                        {l.accuracy && <Bands accuracy={l.accuracy} />}
                      </div>
                    </m.li>
                  ))}
                </AnimatePresence>
              </ul>
            </div>
          )}
        </section>

        <AnimatePresence>
          {finished && (
            <m.section
              key="done"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 30 }}
              className="card p-5 md:p-6"
              aria-labelledby="results"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 id="results" className="wide text-xl">
                  {finished.made === 0 ? t("Nothing was converted") : finished.made === 1 ? t("1 profile ready") : t("{n} profiles ready", { n: finished.made })}
                </h2>
                <p className="text-[14px] text-ink-2">
                  {[finished.skipped && t("{n} skipped", { n: finished.skipped }), finished.failed && t("{n} failed", { n: finished.failed })].filter(Boolean).join(" · ")}
                </p>
              </div>
              {results.length > 0 && (
                <>
                  {results.length > 1 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={btnPrimary}
                        onClick={() => download(zipFiles(results.map((r) => ({ filename: r.filename, data: r.data }))), `RAWDaddy profiles ${today()}.zip`)}
                      >
                        {t("Download all (.zip)")}
                      </button>
                    </div>
                  )}
                  <ul className="mt-4 divide-y divide-rule border-y border-rule">
                    {results.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[14.5px]">
                        <span className="min-w-0">
                          <span className="font-semibold">{r.camera}</span>
                          <span className="text-ink-2"> · {r.look}</span>
                          <span className="block text-[12.5px] text-ink-3">{t("Checked: valid DCP · built from the {camera} version", { camera: r.from })}</span>
                        </span>
                        <button
                          type="button"
                          className="min-h-9 font-semibold text-link hover:underline"
                          onClick={() => download(new Blob([r.data as BlobPart], { type: "application/octet-stream" }), r.filename)}
                        >
                          {t("Download .dcp")}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <InstallSteps />
                </>
              )}
            </m.section>
          )}
        </AnimatePresence>

        <details className="group mt-10 rounded-xl border border-rule">
          <summary className="cursor-pointer list-none px-5 py-4 text-[15px] font-bold marker:hidden">
            <span className="mr-2 inline-block text-ink-3 transition-transform group-open:rotate-90">›</span>
            {t("How it works")}
          </summary>
          <div className="max-w-[68ch] space-y-3 px-5 pb-5 text-[14.5px] leading-relaxed text-ink-2">
            <p>
              {t("A camera profile applies its steps in order: camera matrices, then a calibration table, then the look table, then a tone curve. Look makers build on Adobe Standard, so a look can be measured as what it does on top of Adobe Standard's calibration.")}
            </p>
            <p>
              {t("RAWDaddy inverts Adobe Standard's calibration for the look's own camera, measures what the look does to every colour, and fits a new look table over 200,000 sample colours. The new profile is the new camera's Adobe Standard (its matrices and calibration) with that table and the look's own tone curve.")}
            </p>
            <p>
              {t("The accuracy check rebuilds the look for its own camera and compares it with the original across 40,000 colours. Under about 1 ΔE is invisible side by side.")}
            </p>
            <p>{t("The method comes from Extra Sauce; this is a port that runs in the browser.")}</p>
          </div>
        </details>
      </div>
    </div>
  );
}

/** A folder path with a Copy button, for pasting into the folder picker. */
function PathCopy({ path }: { path: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <code className="break-all">{path}</code>
      <button
        type="button"
        className="min-h-8 text-[13px] font-semibold text-link underline-offset-2 hover:underline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(path);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          } catch {
            /* clipboard blocked: the path is selectable */
          }
        }}
      >
        {copied ? t("Copied") : t("Copy")}
      </button>
    </span>
  );
}

function LogIcon({ kind }: { kind: LogKind }) {
  const cls =
    kind === "ok" ? "bg-ok" : kind === "error" ? "bg-err" : kind === "check" ? "bg-ok/60" : kind === "skip" ? "border-2 border-ink-3" : "border-2 border-action";
  return <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${cls}`} aria-hidden />;
}

/** Shadows / midtones / highlights accuracy, as short bars (5 ΔE = full width). */
function Bands({ accuracy }: { accuracy: LookSource["accuracy"] }) {
  const t = useT();
  const names = [t("Shadows"), t("Midtones"), t("Highlights")];
  return (
    <dl className="mt-2 grid max-w-sm grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 text-[12.5px]">
      {accuracy.bands.map((b, i) => (
        <div key={i} className="contents">
          <dt className="text-ink-3">{names[i]}</dt>
          <dd className="h-1.5 overflow-hidden rounded-full bg-well">
            <m.div
              className={`h-full origin-left rounded-full ${b.mean < 1.5 ? "bg-ok" : b.mean < 3 ? "bg-warn" : "bg-err"}`}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: Math.min(1, Math.max(0.03, b.mean / 5)) }}
              transition={{ type: "spring", stiffness: 160, damping: 24, delay: 0.05 * i }}
            />
          </dd>
          <dd className="num text-right text-ink-2">{b.mean.toFixed(1)} ΔE</dd>
        </div>
      ))}
    </dl>
  );
}

function InstallSteps() {
  const t = useT();
  const tn = useTn();
  return (
    <div className="mt-6 grid gap-5 text-[14.5px] md:grid-cols-2">
      <div>
        <h3 className="font-bold">{t("Install on a Mac")}</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink-2">
          <li>{t("In Finder, choose Go › Go to Folder (⇧⌘G).")}</li>
          <li>{tn("Paste {path}", { path: <code className="break-all text-ink">~/Library/Application Support/Adobe/CameraRaw/CameraProfiles</code> })}</li>
          <li>{t("Drop the .dcp files in (a subfolder is fine).")}</li>
          <li>{t("Restart Lightroom.")}</li>
        </ol>
      </div>
      <div>
        <h3 className="font-bold">{t("Install on Windows")}</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink-2">
          <li>{t("Press Windows + R.")}</li>
          <li>{tn("Paste {path}", { path: <code className="break-all text-ink">%APPDATA%\Adobe\CameraRaw\CameraProfiles</code> })}</li>
          <li>{t("Drop the .dcp files in (a subfolder is fine).")}</li>
          <li>{t("Restart Lightroom.")}</li>
        </ol>
      </div>
      <p className="text-ink-3 md:col-span-2">
        {t("The look shows up in Lightroom's profile browser under its original name, for the new camera's raw files.")}
      </p>
    </div>
  );
}
