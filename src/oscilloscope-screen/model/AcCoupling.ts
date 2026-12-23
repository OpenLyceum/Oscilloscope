/**
 * AcCoupling.ts
 *
 * The exact, settled output of AC coupling (a first-order high-pass) for each
 * periodic generator waveform.
 *
 * The filter obeys y' = x' − y/τ. Every waveform is either a sine, whose steady state
 * is a gain and a phase lead, or a chain of straight segments, on each of which y
 * relaxes exponentially toward slope·τ. Solving it this way gives the same answer at
 * any time/div, with no start-up transient and no dependence on a sample rate.
 */

import { AC_COUPLING_TIME_CONSTANT } from "../../OscilloscopeConstants.js";
import type { Waveform } from "./Waveform.js";

/** A straight piece of a normalized waveform, over phases [start, end) of one cycle. */
type Segment = { readonly start: number; readonly end: number; readonly value: number; readonly slope: number };

function segmentsOf(waveform: Waveform, duty: number): Segment[] {
  switch (waveform) {
    case "square":
      return [
        { start: 0, end: duty, value: 1, slope: 0 },
        { start: duty, end: 1, value: -1, slope: 0 },
      ];
    case "pulse":
      return [
        { start: 0, end: duty, value: 1, slope: 0 },
        { start: duty, end: 1, value: 0, slope: 0 },
      ];
    case "triangle":
      return [
        { start: 0, end: 0.25, value: 0, slope: 4 },
        { start: 0.25, end: 0.75, value: 1, slope: -4 },
        { start: 0.75, end: 1, value: -1, slope: 4 },
      ];
    case "sawtooth":
      return [{ start: 0, end: 1, value: -1, slope: 2 }];
    default:
      return [];
  }
}

/**
 * Returns the AC-coupled shape of `waveform` as a function of phase in cycles, in the
 * normalized units of `waveformSample`. Returns null for a waveform with no steady
 * state (noise) or a non-positive frequency.
 */
export function createAcCoupledShape(
  waveform: Waveform,
  frequency: number,
  duty: number,
): ((cycles: number) => number) | null {
  if (waveform === "noise" || !(frequency > 0)) {
    return null;
  }

  if (waveform === "sine") {
    const omegaTau = 2 * Math.PI * frequency * AC_COUPLING_TIME_CONSTANT;
    const gain = omegaTau / Math.hypot(1, omegaTau);
    const lead = Math.atan2(1, omegaTau);
    return (cycles) => gain * Math.sin(2 * Math.PI * (cycles - Math.floor(cycles)) + lead);
  }

  const segments = segmentsOf(waveform, duty);
  // Time constants per cycle.
  const decay = 1 / (frequency * AC_COUPLING_TIME_CONSTANT);

  /** Filter output `phase` cycles into a segment that starts at output `y0`. */
  const relax = (y0: number, slope: number, phase: number): number =>
    y0 * Math.exp(-decay * phase) - (slope * Math.expm1(-decay * phase)) / decay;

  /** Runs one cycle from output `y`, returning the output at each segment start and at the end. */
  const runCycle = (y: number): number[] => {
    const outputs = [y];
    let output = y;
    segments.forEach((segment, i) => {
      const length = segment.end - segment.start;
      const next = segments[(i + 1) % segments.length] ?? segment;
      const jump = next.value - (segment.value + segment.slope * length);
      output = relax(output, segment.slope, length) + jump;
      outputs.push(output);
    });
    return outputs;
  };

  // One cycle maps y to y·e^(−decay) + b, so the periodic output is b / (1 − e^(−decay)).
  const response = runCycle(0)[segments.length] ?? 0;
  const starts = runCycle(response / -Math.expm1(-decay));

  return (cycles) => {
    const phase = cycles - Math.floor(cycles);
    let i = segments.length - 1;
    while (i > 0 && phase < (segments[i]?.start ?? 0)) {
      i--;
    }
    const segment = segments[i];
    return segment ? relax(starts[i] ?? 0, segment.slope, phase - segment.start) : 0;
  };
}
