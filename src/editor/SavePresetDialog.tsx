import { useEffect, useState } from "react";
import { changedKeys, DEFAULT_PRESET_GROUPS, GROUP_ORDER, GROUPS, pick, type EditParams, type Group } from "../edit/model";
import { savePreset } from "../lib/library";
import { k, useT } from "../i18n";
import { Modal } from "../components/Modal";

export const GROUP_LABEL: Record<Group, string> = {
  tone: k("Light"),
  wb: k("White balance"),
  presence: k("Clarity, vibrance, saturation"),
  color: k("Colour mixer and black & white"),
  curves: k("Curves"),
  grading: k("Colour grading"),
  effects: k("Grain and vignette"),
  motion: k("Motion blur"),
  detail: k("Sharpening and noise reduction"),
  geometry: k("Crop and rotation"),
};

/** Save the current adjustments as a preset, choosing which groups it carries. */
export function SavePresetDialog({ open, onClose, params, name: suggested, onSaved }: { open: boolean; onClose: () => void; params: EditParams; name: string; onSaved: (name: string) => void }) {
  const t = useT();
  const changed = (g: Group) => changedKeys(Object.fromEntries(GROUPS[g].map((key) => [key, params[key]]))).length > 0;
  const [name, setName] = useState(suggested);
  const [groups, setGroups] = useState<Group[]>([]);
  const [tags, setTags] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(suggested);
    setGroups(DEFAULT_PRESET_GROUPS.filter(changed));
    setTags("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = async () => {
    setBusy(true);
    const tagList = tags.split(",").map((s) => s.trim()).filter(Boolean);
    await savePreset({ id: crypto.randomUUID(), name: name.trim() || suggested, values: pick(params, groups), groups, tags: tagList, favourite: false, source: { kind: "edit" } });
    setBusy(false);
    onSaved(name.trim() || suggested);
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("Save as preset")}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className="btn" onClick={save} disabled={busy || !groups.length}>
            {t("Save preset")}
          </button>
        </>
      }
    >
      <label className="block text-[13.5px] font-semibold text-ink-2">
        {t("Name")}
        <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[15px] font-normal text-ink" />
      </label>
      <fieldset className="mt-4">
        <legend className="text-[13.5px] font-semibold text-ink-2">{t("Include")}</legend>
        <p className="mt-0.5 text-[12.5px] text-ink-3">{t("Groups you changed are ticked. A preset only changes what it includes.")}</p>
        <div className="mt-2 grid gap-0.5 sm:grid-cols-2">
          {GROUP_ORDER.map((g) => (
            <label key={g} className="flex min-h-9 items-center gap-2.5 text-[14px]">
              <input type="checkbox" checked={groups.includes(g)} onChange={(e) => setGroups(e.target.checked ? [...groups, g] : groups.filter((x) => x !== g))} className="h-4 w-4 accent-[var(--link)]" />
              <span className={changed(g) ? "font-semibold" : "text-ink-2"}>{t(GROUP_LABEL[g])}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="mt-4 block text-[13.5px] font-semibold text-ink-2">
        {t("Tags")} <span className="font-normal text-ink-3">({t("optional, separated by commas")})</span>
        <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t("e.g. street, warm")} className="mt-1.5 block w-full rounded-[10px] border border-rule bg-well px-3 py-2 text-[15px] font-normal text-ink" />
      </label>
    </Modal>
  );
}
