import type { DcpRequest, DcpResponse } from "../engine/dcp/dcp.worker";
import type { LookSource } from "../engine/dcp/output";

export type Stage = "calibration" | "fit" | "check";

let worker: Worker | null = null;
const jobs = new Map<string, { resolve: (s: LookSource) => void; reject: (e: Error) => void; onProgress?: (s: Stage, f: number) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("../engine/dcp/dcp.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<DcpResponse>) => {
      const m = e.data;
      const job = jobs.get(m.id);
      if (!job) return;
      if (m.kind === "progress") job.onProgress?.(m.stage, m.fraction);
      else {
        jobs.delete(m.id);
        if (m.kind === "done") job.resolve(m.source);
        else job.reject(new Error(m.error));
      }
    };
    worker.onerror = (e) => {
      for (const j of jobs.values()) j.reject(new Error(e.message || "The profile worker stopped."));
      jobs.clear();
      worker = null;
    };
  }
  return worker;
}

/** Analyse a look against the Adobe Standard profile of the camera it was made for (in a worker). */
export function analyseLook(look: Uint8Array, std: Uint8Array, onProgress?: (s: Stage, f: number) => void): Promise<LookSource> {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    jobs.set(id, { resolve, reject, onProgress });
    const req: DcpRequest = { id, look, std };
    getWorker().postMessage(req);
  });
}

/** Overall fraction done for one analysis, weighting the stages by how long they take. */
export function overall(stage: Stage, f: number): number {
  return stage === "calibration" ? 0.45 * f : stage === "fit" ? 0.45 + 0.5 * f : 0.95 + 0.05 * f;
}
