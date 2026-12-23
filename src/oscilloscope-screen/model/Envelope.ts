/**
 * Envelope.ts
 *
 * Minimum-to-maximum envelopes: what a sweep too slow to resolve single cycles looks
 * like on a scope with peak detection. Point-sampling such a signal instead would draw
 * a false, lower frequency.
 */

import { ENVELOPE_COLUMN_SAMPLES, ENVELOPE_PERIOD_SAMPLES } from "../../OscilloscopeConstants.js";

/** Lowest and highest voltage in each display column. */
export type Envelope = { readonly min: Float32Array; readonly max: Float32Array };

export function createEnvelope(columns: number): Envelope {
  return { min: new Float32Array(columns), max: new Float32Array(columns) };
}

/**
 * Fills `out` with the extremes of a periodic signal around each column.
 *
 * @param voltageAt - noiseless voltage at a time in seconds
 * @param repetitionRate - cycles per second of the signal
 * @param startSeconds - time of the first column
 * @param windowSeconds - time from the first column to the last
 * @param noiseSample - additive noise, which widens each column
 */
export function fillPeriodicEnvelope(
  out: Envelope,
  voltageAt: (t: number) => number,
  repetitionRate: number,
  startSeconds: number,
  windowSeconds: number,
  noiseSample: () => number,
): void {
  const columns = out.min.length;
  const columnSeconds = windowSeconds / Math.max(1, columns - 1);

  let min = 0;
  let max = 0;
  const scan = (from: number, duration: number, steps: number): void => {
    min = Number.POSITIVE_INFINITY;
    max = Number.NEGATIVE_INFINITY;
    for (let j = 0; j <= steps; j++) {
      const v = voltageAt(from + (j / steps) * duration);
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
  };

  // A column that spans a whole cycle always holds the same extremes.
  const spansCycle = repetitionRate * columnSeconds >= 1;
  if (spansCycle) {
    scan(startSeconds, 1 / repetitionRate, ENVELOPE_PERIOD_SAMPLES);
  }
  for (let i = 0; i < columns; i++) {
    if (!spansCycle) {
      scan(startSeconds + (i - 0.5) * columnSeconds, columnSeconds, ENVELOPE_COLUMN_SAMPLES);
    }
    out.min[i] = min - Math.abs(noiseSample());
    out.max[i] = max + Math.abs(noiseSample());
  }
}

/** Mirrors an envelope about 0 V, in place. */
export function negateEnvelope({ min, max }: Envelope): void {
  for (let i = 0; i < min.length; i++) {
    const low = min[i] ?? 0;
    min[i] = 0 - (max[i] ?? 0);
    max[i] = 0 - low;
  }
}
