/// <reference lib="webworker" />
/** Fits a style (the slow part) once, then bakes LUTs for any tone and strength quickly. */
import { bakeTransfer, fullTransfer, paletteTransfer, pairTransfer, samplePairs, sampleColors, type Method, type Transform } from "./transfer";

export type StyleRequest =
  | { id: number; kind: "fit"; method: Method; refs: Uint8ClampedArray[]; mine: Uint8ClampedArray[] }
  | { id: number; kind: "bake"; tone: number; strength: number; n: number };
export type StyleResponse = { id: number; ok: true; lut?: Float32Array } | { id: number; ok: false; error: string };

let fitted: Transform | null = null;
const join = (arrs: Float32Array[]) => {
  const out = new Float32Array(arrs.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of arrs) {
    out.set(a, o);
    o += a.length;
  }
  return out;
};

self.onmessage = (e: MessageEvent<StyleRequest>) => {
  const m = e.data;
  const post = (r: StyleResponse, t: Transferable[] = []) => (self as unknown as Worker).postMessage(r, t);
  try {
    if (m.kind === "fit") {
      if (m.method === "pair") {
        const { src, dst } = samplePairs(m.mine[0], m.refs[0]);
        fitted = pairTransfer(src, dst);
      } else {
        const per = Math.floor(60000 / Math.max(1, m.refs.length));
        const ref = join(m.refs.map((r) => sampleColors(r, per)));
        const mine = join(m.mine.map((r) => sampleColors(r, Math.floor(60000 / Math.max(1, m.mine.length)))));
        fitted = m.method === "full" ? fullTransfer(mine, ref) : paletteTransfer(mine, ref);
      }
      post({ id: m.id, ok: true });
      return;
    }
    if (!fitted) throw new Error("Nothing to bake yet.");
    const lut = bakeTransfer(fitted, { tone: m.tone, strength: m.strength, n: m.n });
    post({ id: m.id, ok: true, lut }, [lut.buffer]);
  } catch (err) {
    post({ id: m.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
