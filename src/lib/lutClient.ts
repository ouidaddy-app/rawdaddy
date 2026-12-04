import type { WorkerRequest, WorkerResponse } from "../engine/lut.worker";

type Ok = Extract<WorkerResponse, { ok: true }>;

let worker: Worker | null = null;
const pending = new Map<string, { resolve: (r: Ok) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("../engine/lut.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data);
      else p.reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message || "The processing worker crashed."));
      pending.clear();
      worker = null;
    };
  }
  return worker;
}

/** Read an edited chart off the main thread. The pixel buffer is transferred, not copied. */
export function makeLut(req: Omit<WorkerRequest, "id">): Promise<Ok> {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ ...req, id }, [req.rgba.buffer]);
  });
}
