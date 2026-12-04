/**
 * Writing a converted profile, and checking the result. Kept apart from the heavy maths so the page
 * can write files without loading the engine (which runs in a worker).
 */
import { arr, floatEntry, longEntry, num, readDcp, readEntries, str, textEntry, writeDcp, type RawEntries } from "./file";
import type { Dims } from "./pipeline";

export const LOOK_DIMS: Dims = [90, 25, 16]; // hues, sats, vals

export interface Accuracy {
  mean: number;
  p95: number;
  /** shadows, midtones, highlights (Lab lightness 0-35, 35-70, 70+) */
  bands: { mean: number; p95: number }[];
}

export interface LookSource {
  name: string;
  camera: string;
  table: Float32Array;
  /** flat x, y pairs */
  tone: Float64Array;
  accuracy: Accuracy;
  filledPct: number;
  /** BaselineExposureOffset entry of the look, carried over with the tone curve */
  exposureOffset?: { type: number; count: number; data: Uint8Array };
}

/** The target camera's Adobe Standard profile, with the look's table and tone curve. */
export function writeProfile(src: LookSource, targetStd: Uint8Array, profileName?: string): Uint8Array {
  const entries: RawEntries = readEntries(targetStd);
  const [nh, ns, nv] = LOOK_DIMS;
  entries.set(50936, textEntry(profileName || src.name));
  entries.set(50942, textEntry(`Converted from ${src.name} (${src.camera}) over Adobe Standard`));
  entries.set(50941, longEntry(0)); // embed policy: allow copying
  entries.set(50981, longEntry(nh, ns, nv));
  entries.set(50982, floatEntry(src.table));
  entries.set(51108, longEntry(1)); // look table uses sRGB value encoding
  entries.set(50940, floatEntry(src.tone));
  // exposure offset: some packs set one per camera alongside the tone curve; carry it over with the curve
  if (src.exposureOffset) entries.set(51109, src.exposureOffset);
  else entries.delete(51109);
  return writeDcp(entries);
}

/** Re-read a written profile and check it's one Lightroom will load. Returns problems, if any. */
export function validateProfile(bytes: Uint8Array, expect: { camera: string; name: string }): string[] {
  const problems: string[] = [];
  let info;
  try {
    info = readDcp(bytes).info;
  } catch (e) {
    return [e instanceof Error ? e.message : "Unreadable file."];
  }
  const [nh, ns, nv] = LOOK_DIMS;
  if (str(info.UniqueCameraModel) !== expect.camera) problems.push("The camera model inside doesn't match.");
  if (str(info.ProfileName) !== expect.name) problems.push("The profile name inside doesn't match.");
  if (!arr(info.ColorMatrix1) || arr(info.ColorMatrix1)!.length !== 9) problems.push("The colour matrix is missing.");
  const dims = arr(info.LookTableDims);
  if (!dims || dims[0] !== nh || dims[1] !== ns || dims[2] !== nv) problems.push("The look table size is wrong.");
  const data = arr(info.LookTableData);
  if (!data || data.length !== nh * ns * nv * 3) problems.push("The look table is incomplete.");
  else if (data.some((v) => !Number.isFinite(v))) problems.push("The look table has invalid numbers.");
  if (num(info.LookTableEncoding) !== 1) problems.push("The look table encoding is wrong.");
  const tc = arr(info.ProfileToneCurve);
  if (!tc || tc.length < 4 || tc.length % 2) problems.push("The tone curve is missing.");
  else {
    for (let i = 0; i < tc.length; i += 2) {
      if (!(tc[i] >= 0 && tc[i] <= 1 && tc[i + 1] >= 0 && tc[i + 1] <= 1) || (i && tc[i] <= tc[i - 2])) {
        problems.push("The tone curve is malformed.");
        break;
      }
    }
  }
  return problems;
}
