/**
 * Which camera's version of a look to convert from, and finding Adobe Standard profiles.
 * Port of Extra Sauce's converter.closest_source and adobe_standard_cameras (GPL-3.0).
 */

// VSCO tuned its per-camera versions in batches. Within a brand's latest batch (2014-18) the versions
// agree within about 1 ΔE, and rebuilt from any of them a newer body lands within about 1 ΔE too; an
// older batch lands 3-5 ΔE away. (Extra Sauce's measurement, against VSCO's own versions.)
export const LATEST_BATCH: Record<string, Set<string>> = {
  canon: new Set(["Canon EOS R", "Canon EOS 5D Mark IV", "Canon EOS 6D Mark II", "Canon EOS 80D", "Canon EOS 77D",
    "Canon EOS 800D", "Canon EOS 200D", "Canon EOS M5", "Canon EOS M6", "Canon EOS M100",
    "Canon EOS-1D X Mark II", "Canon EOS 7D Mark II", "Canon EOS 750D", "Canon EOS 760D", "Canon EOS 1300D",
    "Canon EOS 1500D", "Canon PowerShot G3 X", "Canon PowerShot G7 X", "Canon PowerShot G7 X Mark II",
    "Canon PowerShot G9 X"]),
  nikon: new Set(["Nikon Z 6", "Nikon D850", "Nikon D750", "Nikon D5", "Nikon D500", "Nikon D7500", "Nikon D5600",
    "Nikon D5500", "Nikon D3500"]),
  sony: new Set(["Sony ILCE-7M3", "Sony ILCE-7RM3", "Sony ILCE-9", "Sony ILCE-7RM2", "Sony ILCE-6300", "Sony ILCE-6500",
    "Sony DSC-RX100M6", "Sony DSC-RX1RM2", "Sony ILCA-99M2", "Sony ILCA-68"]),
  fujifilm: new Set(["Fujifilm X-T3", "Fujifilm X-H1", "Fujifilm X-T2", "Fujifilm X-T20", "Fujifilm X-Pro2", "Fujifilm X-E3",
    "Fujifilm X100F", "Fujifilm GFX 50S", "Fujifilm X-E2S", "Fujifilm X70", "Fujifilm X30",
    "Fujifilm X-A2", "Fujifilm X-A3", "Fujifilm X-A10"]),
};

/* ---------- difflib.SequenceMatcher(None, a, b).ratio() ---------- */

function longestMatch(a: string[], b2j: Map<string, number[]>, alo: number, ahi: number, blo: number, bhi: number) {
  let besti = alo, bestj = blo, bestsize = 0;
  let j2len = new Map<number, number>();
  for (let i = alo; i < ahi; i++) {
    const next = new Map<number, number>();
    for (const j of b2j.get(a[i]) ?? []) {
      if (j < blo) continue;
      if (j >= bhi) break;
      const k = (j2len.get(j - 1) ?? 0) + 1;
      next.set(j, k);
      if (k > bestsize) {
        besti = i - k + 1;
        bestj = j - k + 1;
        bestsize = k;
      }
    }
    j2len = next;
  }
  return [besti, bestj, bestsize] as const;
}

/** Python's difflib ratio, for strings (no junk; autojunk only matters at 200+ characters). */
export function seqRatio(a: string, b: string): number {
  const A = [...a], B = [...b];
  const b2j = new Map<string, number[]>();
  B.forEach((ch, j) => {
    const l = b2j.get(ch);
    if (l) l.push(j);
    else b2j.set(ch, [j]);
  });
  if (B.length >= 200) {
    const ntest = Math.floor(B.length / 100) + 1;
    for (const [ch, idx] of [...b2j]) if (idx.length > ntest) b2j.delete(ch);
  }
  const aa = A, bb = B;
  let matches = 0;
  const queue: [number, number, number, number][] = [[0, aa.length, 0, bb.length]];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop()!;
    let [i, j, k] = longestMatch(aa, b2j, alo, ahi, blo, bhi);
    // extend over elements left out as popular (long strings only), like difflib
    while (i > alo && j > blo && aa[i - 1] === bb[j - 1] && !b2j.has(bb[j - 1])) { i--; j--; k++; }
    while (i + k < ahi && j + k < bhi && aa[i + k] === bb[j + k] && !b2j.has(bb[j + k])) k++;
    if (k) {
      matches += k;
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
    }
  }
  const t = aa.length + bb.length;
  return t ? (2 * matches) / t : 1;
}

/** Python's round(x, 3), half to even. */
function round3(x: number): number {
  const y = x * 1000;
  const f = Math.floor(y);
  const d = y - f;
  const r = d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;
  return r / 1000;
}

const commonPrefix = (a: string, b: string) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
};

/** first number in the model name (after the brand) */
function modelNumber(s: string): number {
  const parts = s.trim().split(/\s+/);
  const rest = parts.length > 1 ? s.trim().replace(/^\S+\s+/, "") : s.trim();
  const m = rest.match(/\d+/);
  return m ? parseInt(m[0], 10) : 0;
}

function cmpKey(a: (number | string)[], b: (number | string)[]): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

/**
 * Default pick of which version of a look to convert from: same brand, the brand's latest batch where
 * the look has versions in it, then the nearest model name. The user can choose instead.
 */
export function closestSource(target: string, cameras: string[]): string {
  const brand = (target.trim().split(/\s+/)[0] ?? "").toLowerCase();
  let same = cameras.filter((c) => (c.trim().split(/\s+/)[0] ?? "").toLowerCase() === brand);
  if (!same.length) same = cameras;
  const batch = LATEST_BATCH[brand];
  const inBatch = batch ? same.filter((c) => batch.has(c)) : [];
  if (inBatch.length) same = inBatch;
  const t = target.toLowerCase();
  const key = (c: string) => [
    commonPrefix(c.toLowerCase(), t),
    round3(seqRatio(c.toLowerCase(), t)),
    -Math.abs(modelNumber(c) - modelNumber(target)),
    c,
  ];
  let best = same[0];
  let bestKey = key(best);
  for (const c of same.slice(1)) {
    const k = key(c);
    if (cmpKey(k, bestKey) > 0) {
      best = c;
      bestKey = k;
    }
  }
  return best;
}

/* ---------- Adobe Standard files ---------- */

const STD_RE = /^(.+?) Adobe Standard( v2)?\.dcp$/i;

/** Camera model from an Adobe Standard file name, or null. `v2` marks Adobe's newer versions. */
export function parseStdName(filename: string): { model: string; v2: boolean } | null {
  const m = filename.match(STD_RE);
  return m ? { model: m[1], v2: !!m[2] } : null;
}

export function safeFilename(s: string): string {
  return s.replace(/[<>:"/\\|?*]/g, "_");
}
