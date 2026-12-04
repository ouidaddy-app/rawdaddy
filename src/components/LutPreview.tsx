import { useDeferredValue, useMemo, useRef, useState } from "react";
import { testField } from "../engine/demo";
import { withLut } from "../lib/chartImage";
import { decodePreview } from "../lib/decode";
import { BeforeAfter } from "./BeforeAfter";
import { ChartCanvas } from "./ChartCanvas";
import { useT } from "../i18n";

let sharedField: ImageData | null = null;

/** Before/after of a LUT on test colours, or on the person's own photo (which stays on the device). */
export function LutPreview({ lut, n, strength = 1 }: { lut: ArrayLike<number>; n: number; strength?: number }) {
  const t = useT();
  const field = useMemo(() => (sharedField ??= testField(640, 200)), []);
  const [photo, setPhoto] = useState<ImageData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const before = photo ?? field;
  // keep the slider responsive: the image catches up a frame later
  const k = useDeferredValue(strength);
  const after = useMemo(() => withLut(before, lut, n, k), [before, lut, n, k]);

  return (
    <div className="mt-4">
      {photo ? (
        <BeforeAfter before={before} after={after} className="rounded-[10px]" />
      ) : (
        // the test colours change across the frame, so stack them rather than split them
        <div className="grid gap-px overflow-hidden rounded-[10px] bg-rule">
          {([["Original", before], ["LUT", after]] as const).map(([label, img]) => (
            <div key={label} className="relative">
              <ChartCanvas img={img} label={label === "LUT" ? t("Test colours, with the LUT") : t("Test colours, original")} smooth />
              <span className="pointer-events-none absolute bottom-2 left-2 rounded-sm bg-black/50 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                {label === "LUT" ? "LUT" : t("Original")}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px]">
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className="font-semibold text-ink underline underline-offset-2 hover:text-ink-2 disabled:opacity-50"
        >
          {busy ? t("Opening…") : photo ? t("Try another photo") : t("Try it on one of your photos")}
        </button>
        {photo && (
          <button type="button" onClick={() => setPhoto(null)} className="text-ink-3 underline underline-offset-2 hover:text-ink-2">
            {t("Back to the test colours")}
          </button>
        )}
        <span className="text-ink-3">{t("The photo stays on this device.")}</span>
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              setErr(null);
              setBusy(true);
              setPhoto(await decodePreview(f));
            } catch {
              setErr(t("Couldn't open that photo. Try a JPEG or PNG."));
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
      {err && <p className="mt-1 text-[13.5px] text-err">{err}</p>}
    </div>
  );
}
