/// <reference lib="webworker" />
import { ConversionError, defaultSamples, prepare, type Samples } from "./transfer";
import { DcpError } from "./file";
import type { LookSource } from "./output";

export type DcpRequest = { id: string; look: Uint8Array; std: Uint8Array };
export type DcpResponse =
  | { id: string; kind: "progress"; stage: "calibration" | "fit" | "check"; fraction: number }
  | { id: string; kind: "done"; source: LookSource }
  | { id: string; kind: "error"; error: string };

let samples: Samples | null = null;
const post = (m: DcpResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = (e: MessageEvent<DcpRequest>) => {
  const { id, look, std } = e.data;
  try {
    samples ??= defaultSamples();
    let last = 0;
    const source = prepare(look, std, samples, (stage, fraction) => {
      const now = performance.now();
      if (fraction === 0 || fraction === 1 || now - last > 120) {
        last = now;
        post({ id, kind: "progress", stage, fraction });
      }
    });
    post({ id, kind: "done", source }, [source.table.buffer]);
  } catch (err) {
    const expected = err instanceof ConversionError || err instanceof DcpError;
    post({ id, kind: "error", error: expected ? (err as Error).message : `Couldn't analyse this profile (${err instanceof Error ? err.message : String(err)}).` });
  }
};
