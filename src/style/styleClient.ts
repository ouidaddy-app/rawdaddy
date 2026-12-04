import type { Method } from "./transfer";
import type { StyleRequest, StyleResponse } from "./style.worker";

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { ok: (r: StyleResponse & { ok: true }) => void; bad: (e: Error) => void }>();

function w(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./style.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<StyleResponse>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.ok(e.data);
      else p.bad(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.bad(new Error(e.message || "The processing worker crashed."));
      pending.clear();
      worker = null;
    };
  }
  return worker;
}
const send = (req: Omit<StyleRequest, "id">, transfer: Transferable[] = []) =>
  new Promise<StyleResponse & { ok: true }>((ok, bad) => {
    const id = ++seq;
    pending.set(id, { ok, bad });
    w().postMessage({ ...req, id }, transfer);
  });

/** Study the references (and your photos) once. Pixel buffers are copied, so the page keeps its own. */
export async function fitStyle(method: Method, refs: ImageData[], mine: ImageData[]) {
  const copy = (d: ImageData) => new Uint8ClampedArray(d.data);
  const r = refs.map(copy), m = mine.map(copy);
  await send({ kind: "fit", method, refs: r, mine: m } as Omit<StyleRequest, "id">, [...r, ...m].map((a) => a.buffer));
}
export async function bakeStyle(tone: number, strength: number, n = 33): Promise<Float32Array> {
  return (await send({ kind: "bake", tone, strength, n } as Omit<StyleRequest, "id">)).lut!;
}
