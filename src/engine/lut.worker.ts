/// <reference lib="webworker" />
import { ChartError, LEVELS, readExport, resample, writeCube } from "./lut";

export type WorkerRequest = {
  id: string;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  size: number;
  title: string;
};

export type WorkerResponse =
  | {
      id: string;
      ok: true;
      cube: string;
      lut: Float32Array;
      size: number;
      warnings: string[];
      notes: string[];
      stats: { borderSpread: number; borderNoise: number; patchNoise: number; meanShift: number; scale: number };
      placement: "whole" | "found";
    }
  | { id: string; ok: false; error: string; expected: boolean };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { id, rgba, width, height, size, title } = e.data;
  try {
    const reading = readExport(rgba, width, height);
    const lut = resample(reading.lut, LEVELS, size);
    const cube = writeCube(lut, size, title);
    const f32 = Float32Array.from(lut);
    const msg: WorkerResponse = {
      id, ok: true, cube, lut: f32, size,
      warnings: reading.warnings, notes: reading.notes, stats: reading.stats, placement: reading.placement,
    };
    (self as unknown as Worker).postMessage(msg, [f32.buffer]);
  } catch (err) {
    const msg: WorkerResponse = {
      id, ok: false,
      error: err instanceof Error ? err.message : String(err),
      expected: err instanceof ChartError,
    };
    (self as unknown as Worker).postMessage(msg);
  }
};
