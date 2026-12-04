/** Copying one photo's settings onto another (pure, safe in tests). */
import { bakeLook, effective, GROUPS, type Edit } from "./model";

export interface PasteOptions {
  /** crop, rotation and straightening (off by default: framing is per photo) */
  geometry: boolean;
  masks: boolean;
  /** spot removal: sensor dust sits in the same place on every photo of a shoot */
  spots?: boolean;
}

/** target with the clip's settings; its own framing (and masks) stay unless asked. */
export function pasteInto(target: Edit, clip: Edit, opts: PasteOptions): Edit {
  const src = bakeLook(clip);
  const params = { ...effective(src) };
  if (!opts.geometry) for (const k of GROUPS.geometry) (params as Record<string, unknown>)[k] = target.params[k];
  // masks get new ids; motion blur limited to a mask follows its mask, or stays as it was
  const ids = new Map<string, string>();
  const masks = opts.masks ? src.masks.map((m) => ({ ...m, id: (ids.set(m.id, Math.random().toString(36).slice(2, 10)), ids.get(m.id)!) })) : target.masks;
  if (params.motion?.mask) params.motion = opts.masks ? { ...params.motion, mask: ids.get(params.motion.mask) ?? "" } : target.params.motion;
  return {
    ...target,
    params,
    look: null,
    lut: src.lut,
    masks,
    ...(target.raw ? { raw: clip.raw ?? target.raw } : {}),
    ...(opts.spots ? { spots: (clip.spots ?? []).map((x) => ({ ...x, id: Math.random().toString(36).slice(2, 10) })) } : {}),
  };
}
