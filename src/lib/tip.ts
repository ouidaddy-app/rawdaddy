/**
 * Tips (Ko-fi). The tip sheet is mounted once in the layout; anything can open it with openTip().
 * Ko-fi runs on its own site: the sheet links there in a new tab and loads nothing from it, so the
 * Content-Security-Policy stays closed to other sites.
 *
 * The gentle note after saving: shown after the 3rd photo saved, then every 25th, never twice in a
 * day, and never again once dismissed with "Don't ask again". Counted in this browser only.
 */
import { DONATE_URL } from "../config";

const EVENT = "rawdaddy:tip";
const KEY = "rawdaddy.tip";

export const tipsOn = () => !!DONATE_URL;
export const openTip = () => window.dispatchEvent(new Event(EVENT));
export const onTip = (fn: () => void) => {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
};

type State = { saves: number; last: number; never?: boolean };
const read = (): State => {
  try {
    return { saves: 0, last: 0, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return { saves: 0, last: 0 };
  }
};
const write = (s: State) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: the note just shows less predictably */
  }
};

/** Count photos saved; true when this is a good moment for the note. */
export function countSaves(n: number): boolean {
  if (!tipsOn()) return false;
  const s = read();
  const before = s.saves;
  s.saves += n;
  const due = !s.never && Date.now() - s.last > 24 * 3600e3 && ((before < 3 && s.saves >= 3) || Math.floor(s.saves / 25) > Math.floor(before / 25));
  if (due) s.last = Date.now();
  write(s);
  return due;
}
export const savedSoFar = () => read().saves;
export const neverAsk = () => write({ ...read(), never: true });
