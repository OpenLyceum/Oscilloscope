/**
 * ChannelCapture.ts
 *
 * What one channel recorded on the last accepted sweep: its samples, plus the settings
 * they were taken with. Readouts describe the capture rather than the live controls, so
 * turning a knob on a stopped scope cannot change what was measured.
 *
 * Invert is applied here, once, so every consumer (trace, math, measurements, phase,
 * X-Y, CSV) sees the same polarity.
 */

import { roundSymmetric } from "scenerystack/dot";
import {
  MEASUREMENT_SAMPLE_COUNT,
  TRACE_MIN_SAMPLES_PER_CYCLE,
  TRACE_SAMPLE_COUNT,
} from "../../OscilloscopeConstants.js";
import type { ChannelInput } from "./ChannelInput.js";
import { createEnvelope, type Envelope, fillPeriodicEnvelope, negateEnvelope } from "./Envelope.js";
import type { GeneratorSignal } from "./GeneratorSignal.js";

/** When a sweep was taken. Times are in seconds; `startSeconds` is relative to the trigger. */
export type SweepTiming = {
  /** Trigger instant on the generator's time axis. */
  readonly triggerSeconds: number;
  /** Left edge of the screen, relative to the trigger. */
  readonly startSeconds: number;
  /** Time across the screen. */
  readonly windowSeconds: number;
  /** Time covered by the trace samples: shorter than the window on an under-sampled sweep. */
  readonly traceWindowSeconds: number;
  /** Time covered by the noiseless measurement record. */
  readonly cleanWindowSeconds: number;
};

/** Microphone samples for one sweep, already coupled. */
export type MicrophoneRecord = {
  readonly trace: Float32Array;
  readonly clean: Float32Array;
  readonly envelope: Envelope;
  /** Whether a display column covers more than one microphone sample. */
  readonly needsEnvelope: boolean;
};

function negate(buffer: Float32Array): void {
  for (let i = 0; i < buffer.length; i++) {
    buffer[i] = 0 - (buffer[i] ?? 0);
  }
}

export class ChannelCapture {
  /** The displayed samples, including noise, spanning `traceWindowSeconds`. */
  public readonly trace = new Float32Array(TRACE_SAMPLE_COUNT);

  /** The noiseless samples used for measurements, spanning `cleanWindowSeconds`. */
  public readonly clean = new Float32Array(MEASUREMENT_SAMPLE_COUNT);

  private readonly spectrum = new Float32Array(MEASUREMENT_SAMPLE_COUNT);
  private readonly columns = createEnvelope(TRACE_SAMPLE_COUNT);

  private capturedInput: ChannelInput = "none";
  private capturedSignal: GeneratorSignal | null = null;
  private timing: SweepTiming | null = null;
  private inverted = false;
  private needsEnvelope = false;
  private envelopeStale = false;
  private spectrumStale = false;

  /** What was patched into the channel. */
  public get input(): ChannelInput {
    return this.capturedInput;
  }

  /** The generator signal recorded, or null for the microphone, GND or an open input. */
  public get signal(): GeneratorSignal | null {
    return this.capturedSignal;
  }

  public get isInverted(): boolean {
    return this.inverted;
  }

  /** The noiseless voltage at an absolute time, for a generator capture. */
  public voltageAt(t: number): number {
    const v = this.capturedSignal?.voltageAt(t) ?? 0;
    return this.inverted ? -v : v;
  }

  public noiseSample(): number {
    return this.capturedSignal?.noiseSample() ?? 0;
  }

  /** Records a sweep of a generator output. */
  public recordGenerator(input: ChannelInput, signal: GeneratorSignal, timing: SweepTiming): void {
    this.begin(input, timing);
    this.capturedSignal = signal;

    const center = timing.triggerSeconds + timing.startSeconds + timing.windowSeconds / 2;
    const fill = (buffer: Float32Array, windowSeconds: number): void => {
      const last = buffer.length - 1;
      for (let i = 0; i <= last; i++) {
        buffer[i] = this.voltageAt(center + (i / last - 0.5) * windowSeconds);
      }
    };
    fill(this.trace, timing.traceWindowSeconds);
    if (signal.repetitionRate > 0) {
      fill(this.clean, timing.cleanWindowSeconds);
    } else {
      // Random noise differs on every evaluation, so measure the samples that are drawn.
      const step = (this.trace.length - 1) / (this.clean.length - 1);
      for (let i = 0; i < this.clean.length; i++) {
        this.clean[i] = this.trace[roundSymmetric(i * step)] ?? 0;
      }
    }
    for (let i = 0; i < this.trace.length; i++) {
      this.trace[i] = (this.trace[i] ?? 0) + signal.noiseSample();
    }

    const columnSeconds = timing.windowSeconds / (this.trace.length - 1);
    this.needsEnvelope = signal.repetitionRate * columnSeconds * TRACE_MIN_SAMPLES_PER_CYCLE > 1;
    this.envelopeStale = this.needsEnvelope;
  }

  /** Records a sweep of the microphone. */
  public recordMicrophone(record: MicrophoneRecord, timing: SweepTiming): void {
    this.begin("microphone", timing);
    this.trace.set(record.trace);
    this.clean.set(record.clean);
    this.columns.min.set(record.envelope.min);
    this.columns.max.set(record.envelope.max);
    if (this.inverted) {
      negate(this.trace);
      negate(this.clean);
      negateEnvelope(this.columns);
    }
    this.needsEnvelope = record.needsEnvelope;
  }

  /** Records a grounded or open input. */
  public recordFlat(input: ChannelInput, timing: SweepTiming): void {
    this.begin(input, timing);
    this.trace.fill(0);
    this.clean.fill(0);
    this.columns.min.fill(0);
    this.columns.max.fill(0);
    // The other channel may have shortened the record; the flat line still spans the screen.
    this.needsEnvelope = timing.traceWindowSeconds < timing.windowSeconds;
  }

  private begin(input: ChannelInput, timing: SweepTiming): void {
    this.capturedInput = input;
    this.capturedSignal = null;
    this.timing = timing;
    this.needsEnvelope = false;
    this.envelopeStale = false;
    this.spectrumStale = true;
  }

  /** Sets the polarity, flipping what is already recorded. */
  public setInverted(inverted: boolean): void {
    if (inverted === this.inverted) {
      return;
    }
    this.inverted = inverted;
    negate(this.trace);
    negate(this.clean);
    negateEnvelope(this.columns);
    this.spectrumStale = true;
  }

  /** The envelope across the whole screen, or null when the trace itself resolves the signal. */
  public getEnvelope(): Envelope | null {
    if (!this.needsEnvelope) {
      return null;
    }
    const { capturedSignal: signal, timing } = this;
    if (this.envelopeStale && signal && timing) {
      fillPeriodicEnvelope(
        this.columns,
        (t) => this.voltageAt(t),
        signal.repetitionRate,
        timing.triggerSeconds + timing.startSeconds,
        timing.windowSeconds,
        () => signal.noiseSample(),
      );
      this.envelopeStale = false;
    }
    return this.columns;
  }

  /** The measurement record with noise restored, for the spectrum. */
  public getSpectrumRecord(): Float32Array {
    if (this.spectrumStale) {
      for (let i = 0; i < this.spectrum.length; i++) {
        this.spectrum[i] = (this.clean[i] ?? 0) + this.noiseSample();
      }
      this.spectrumStale = false;
    }
    return this.spectrum;
  }
}
