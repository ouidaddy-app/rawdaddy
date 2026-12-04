import { Modal } from "../components/Modal";
import { Icon } from "../components/icons";
import { k, useMsg, useT } from "../i18n";
import type { Carry, SidecarLine, SidecarRead } from "../edit/lightroom";
import type { Status } from "../edit/xmpPreset";

const LEVEL: Record<Carry, [string, string]> = { close: [k("Close match"), "text-ok"], approximate: [k("Approximate"), "text-warn"], omitted: [k("Left out"), "text-ink-3"] };
const STATUS: Record<Status, [string, string]> = {
  mapped: [k("Carried over"), "text-ok"],
  approximated: [k("Approximate"), "text-warn"],
  unsupported: [k("Left out"), "text-ink-3"],
  ignored: [k("Not a setting"), "text-ink-3"],
};

/** The sidecar for this RAW photo: what carries over, how to use it in Lightroom, and the download. */
export function SidecarDialog({ open, onClose, fileName, sidecar, onDownload }: { open: boolean; onClose: () => void; fileName: string; sidecar: { name: string; report: SidecarLine[] } | null; onDownload: () => void }) {
  const t = useT();
  const msg = useMsg();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("Lightroom sidecar")}
      wide
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t("Close")}
          </button>
          <button type="button" className="btn" onClick={onDownload}>
            <Icon name="download" size={16} />
            {t("Download {file}", { file: sidecar?.name ?? "" })}
          </button>
        </>
      }
    >
      <p className="m-0 text-[14.5px] text-ink-2">{t("A sidecar is a small file Lightroom reads next to the RAW file. Your photo isn't changed or sent anywhere.")}</p>
      <ol className="mt-3 grid list-decimal gap-1.5 pl-5 text-[14px]">
        <li>{t("Put {sidecar} in the same folder as {file}, with the same name.", { sidecar: sidecar?.name ?? "", file: fileName })}</li>
        <li>{t("Lightroom Classic: select the photo, then Metadata › Read Metadata from File. A photo not yet in the catalogue picks it up when you import it.")}</li>
        <li>{t("Camera Raw and Bridge read it when you open the RAW file.")}</li>
      </ol>
      <table className="mt-4 w-full border-collapse text-[13px]">
        <caption className="pb-1 text-left text-[13px] font-semibold text-ink-2">{t("What carries over")}</caption>
        <tbody>
          {sidecar?.report.map((l, i) => (
            <tr key={i} className="border-t border-rule align-top">
              <td className="py-1.5 pr-3 font-semibold">{t(l.setting)}</td>
              <td className={`whitespace-nowrap py-1.5 pr-3 font-semibold ${LEVEL[l.level][1]}`}>{t(LEVEL[l.level][0])}</td>
              <td className="py-1.5 text-ink-2">{l.note ? msg(l.note) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-[12.5px] text-ink-3">{t("Try one photo first: Lightroom and RAWDaddy develop RAW files differently, so check the result before doing a whole shoot.")}</p>
    </Modal>
  );
}

/** What a Lightroom sidecar or preset brought onto this photo. */
export function AppliedDialog({ result, onClose }: { result: (SidecarRead & { file: string }) | null; onClose: () => void }) {
  const t = useT();
  const msg = useMsg();
  const lines = (result?.report ?? []).filter((l) => l.status !== "ignored").sort((a, b) => ["unsupported", "approximated", "mapped"].indexOf(a.status) - ["unsupported", "approximated", "mapped"].indexOf(b.status));
  return (
    <Modal open={!!result} onClose={onClose} title={t("Lightroom settings applied")} wide footer={<button type="button" className="btn" onClick={onClose}>{t("Done")}</button>}>
      {result && (
        <>
          <p className="m-0 text-[14.5px] text-ink-2">
            {t("From {file}.", { file: result.file })}{" "}
            {[result.found.masks === 1 ? t("1 mask") : result.found.masks ? t("{n} masks", { n: result.found.masks }) : "", result.found.crop ? t("crop") : "", result.found.orientation ? t("rotation") : ""].filter(Boolean).join(" · ")}
          </p>
          <p className="mt-2 flex flex-wrap gap-x-4 text-[13.5px]">
            {(["mapped", "approximated", "unsupported"] as const).map((s) => (
              <span key={s} className={`font-semibold ${STATUS[s][1]}`}>
                {t(STATUS[s][0])}: {lines.filter((l) => l.status === s).length}
              </span>
            ))}
          </p>
          <table className="mt-2 w-full border-collapse text-[13px]">
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="border-t border-rule align-top">
                  <td className="py-1.5 pr-3 font-mono text-[12.5px]">{l.field}</td>
                  <td className="max-w-[9rem] truncate py-1.5 pr-3 text-ink-2">{l.value}</td>
                  <td className={`whitespace-nowrap py-1.5 pr-3 font-semibold ${STATUS[l.status][1]}`}>{t(STATUS[l.status][0])}</td>
                  <td className="py-1.5 text-ink-2">{l.note ? msg(l.note) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[12.5px] text-ink-3">{t("Undo takes it all back in one step.")}</p>
        </>
      )}
    </Modal>
  );
}
