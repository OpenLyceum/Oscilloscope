/**
 * GeneratorSignal.ts
 *
 * An immutable copy of one function-generator output, as seen through a channel's
 * coupling. The trigger comparator and the capture both read it, so the sweep is
 * aligned to exactly the waveform that is drawn.
 */

import { dotRandom } from "scenerystack/dot";
import { createAcCoupledShape } from "./AcCoupling.js";
import { type Waveform, waveformSample } from "./Waveform.js";

export type GeneratorSignalSettings = {
  readonly waveform: Waveform;
  /** Hertz. */
  readonly frequency: number;
  /** Zero-to-peak volts. */
  readonly amplitude: number;
  /** DC offset in volts; AC coupling removes it. */
  readonly offset: number;
  readonly dutyCycle: number;
  /** Peak additive noise in volts, 0 when noise is off. */
  readonly noiseAmplitude: number;
  readonly phaseDegrees: number;
  readonly acCoupled: boolean;
};

export class GeneratorSignal {
  public readonly settings: GeneratorSignalSettings;
  private readonly shape: (cycles: number) => number;
  private readonly offset: number;

  public constructor(settings: GeneratorSignalSettings) {
    this.settings = settings;
    const { waveform, frequency, dutyCycle, acCoupled } = settings;
    const direct = (cycles: number): number => waveformSample(waveform, cycles, dutyCycle);
    // The noise waveform has zero mean and lies far above the coupling corner, so AC
    // coupling only removes its offset.
    this.shape = acCoupled ? (createAcCoupledShape(waveform, frequency, dutyCycle) ?? direct) : direct;
    this.offset = acCoupled ? 0 : settings.offset;
  }

  /** Cycles per second, or 0 for the aperiodic noise waveform. */
  public get repetitionRate(): number {
    return this.settings.waveform === "noise" ? 0 : this.settings.frequency;
  }

  /** The noiseless voltage at time `t` (seconds). */
  public voltageAt(t: number): number {
    const { frequency, phaseDegrees, amplitude } = this.settings;
    return amplitude * this.shape(frequency * t + phaseDegrees / 360) + this.offset;
  }

  /** One independent additive-noise sample, in volts. */
  public noiseSample(): number {
    const { noiseAmplitude } = this.settings;
    return noiseAmplitude > 0 ? dotRandom.nextDoubleBetween(-1, 1) * noiseAmplitude : 0;
  }
}
