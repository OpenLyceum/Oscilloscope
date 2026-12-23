/**
 * AudioInput.ts
 *
 * Live microphone signal source, backed by the Web Audio API. It requests
 * microphone access on demand, feeds the stream into an AnalyserNode, and
 * exposes the raw time-domain samples so the oscilloscope can display them.
 *
 * The class degrades gracefully: if the browser lacks the Web Audio / media
 * APIs, or the user denies permission, `statusProperty` reflects that and
 * `fillTrace()` simply produces a flat (zero) line. Nothing here throws.
 */

import { StringUnionProperty } from "scenerystack/axon";
import { roundSymmetric } from "scenerystack/dot";
import { AC_COUPLING_TIME_CONSTANT, AUDIO_FFT_SIZE } from "../../OscilloscopeConstants.js";
import OscilloscopeNamespace from "../../OscilloscopeNamespace.js";
import type { Envelope } from "./Envelope.js";

/** Lifecycle states of the microphone connection, in the order a user meets them. */
const AUDIO_STATUSES = ["idle", "requesting", "active", "denied", "unsupported"] as const;

/** A single microphone lifecycle state. */
export type AudioStatus = (typeof AUDIO_STATUSES)[number];

/** Minimal shape of the AudioContext constructor (standard or webkit-prefixed). */
type AudioContextConstructor = new () => AudioContext;

export type FillTraceOptions = {
  /** How far the trigger point sits right of the screen center, in seconds. */
  readonly horizontalShiftSeconds?: number;
  /** Whether to remove DC and slow drift before triggering. */
  readonly acCoupled?: boolean;
  /** Filled with the lowest and highest microphone sample under each display column. */
  readonly envelope?: Envelope;
  /** Filled with `cleanWindowSeconds` of signal around the screen center. */
  readonly clean?: Float32Array;
  readonly cleanWindowSeconds?: number;
};

/**
 * First-order high-pass modelling AC coupling, in place, at the microphone's own sample
 * rate. The mean is removed first and the filter starts settled, so there is no ramp at
 * the start of the buffer.
 */
function applyAcCoupling(samples: Float32Array, sampleRate: number): void {
  let sum = 0;
  for (const v of samples) {
    sum += v;
  }
  const mean = sum / Math.max(1, samples.length);
  const alpha = AC_COUPLING_TIME_CONSTANT / (AC_COUPLING_TIME_CONSTANT + 1 / sampleRate);
  let previousInput = (samples[0] ?? 0) - mean;
  let output = previousInput;
  for (let i = 0; i < samples.length; i++) {
    const input = (samples[i] ?? 0) - mean;
    output = alpha * (output + input - previousInput);
    samples[i] = output;
    previousInput = input;
  }
}

export class AudioInput {
  /** Current state of the microphone connection. */
  public readonly statusProperty = new StringUnionProperty<AudioStatus>("idle", {
    validValues: [...AUDIO_STATUSES],
  });

  private requestGeneration = 0;
  private isDisposed = false;

  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;

  /** Reusable scratch buffer for the analyser's time-domain data. */
  private readonly timeData: Float32Array<ArrayBuffer>;

  /** Sample rate of the active audio context (updated when the mic starts). */
  private sampleRate = 44100;

  public constructor(fftSize: number = AUDIO_FFT_SIZE) {
    this.timeData = new Float32Array(fftSize);
  }

  /** Whether a live microphone signal is currently available. */
  public get isActive(): boolean {
    return this.statusProperty.value === "active" && this.analyser !== null;
  }

  /**
   * The longest sweep (seconds) this input can actually fill. An `AnalyserNode`
   * only ever hands back its most recent `fftSize` samples, so anything longer
   * would have to be stretched across the display — the oscilloscope clamps its
   * timebase to this instead. Reported at the live context's sample rate, so it
   * tracks the hardware once the microphone starts.
   */
  public get maxWindowSeconds(): number {
    return this.timeData.length / this.sampleRate;
  }

  /** Microphone samples per second. */
  public get samplesPerSecond(): number {
    return this.sampleRate;
  }

  private static getAudioContextConstructor(): AudioContextConstructor | undefined {
    if (typeof window === "undefined") {
      return undefined;
    }
    const audioWindow: typeof window & { webkitAudioContext?: AudioContextConstructor } = window;
    return audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
  }

  /**
   * Whether this document's Permissions-Policy allows `getUserMedia({ audio })`.
   * Calling getUserMedia when the policy forbids microphone logs a console error
   * (`Permissions policy violation`) even if the promise is caught.
   */
  private static isMicrophoneAllowedByPolicy(): boolean {
    if (typeof document === "undefined") {
      return false;
    }
    const policyHolder = document as Document & {
      permissionsPolicy?: { allowsFeature: (feature: string) => boolean };
      featurePolicy?: { allowsFeature: (feature: string) => boolean };
    };
    const policy = policyHolder.permissionsPolicy ?? policyHolder.featurePolicy;
    if (policy && typeof policy.allowsFeature === "function") {
      return policy.allowsFeature("microphone");
    }
    return true;
  }

  /**
   * Requests microphone access and begins analysing the stream. Safe to call
   * repeatedly; a no-op while already requesting or active.
   */
  public async start(): Promise<void> {
    if (this.isDisposed || this.statusProperty.value === "requesting" || this.isActive) {
      return;
    }

    const AudioContextCtor = AudioInput.getAudioContextConstructor();
    const mediaDevices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!(AudioContextCtor && mediaDevices?.getUserMedia && AudioInput.isMicrophoneAllowedByPolicy())) {
      this.statusProperty.value = "unsupported";
      return;
    }

    const generation = ++this.requestGeneration;
    this.statusProperty.value = "requesting";
    try {
      const stream = await mediaDevices.getUserMedia({ audio: true });
      if (generation !== this.requestGeneration) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }
      this.mediaStream = stream;
      const context = new AudioContextCtor();
      this.audioContext = context;
      const analyser = context.createAnalyser();
      analyser.fftSize = this.timeData.length;
      this.analyser = analyser;
      const source = context.createMediaStreamSource(stream);
      this.sourceNode = source;
      source.connect(analyser);

      this.sampleRate = context.sampleRate;

      if (context.state === "suspended") {
        await context.resume();
      }
      if (generation === this.requestGeneration) {
        this.statusProperty.value = "active";
      }
    } catch {
      if (generation !== this.requestGeneration) {
        return;
      }
      this.teardown();
      this.statusProperty.value = "denied";
    }
  }

  /** Releases the microphone and audio graph, returning to the idle state. */
  public stop(): void {
    this.requestGeneration++;
    this.teardown();
    if (this.statusProperty.value === "active" || this.statusProperty.value === "requesting") {
      this.statusProperty.value = "idle";
    }
  }

  private teardown(): void {
    this.sourceNode?.disconnect();
    this.analyser?.disconnect();
    for (const track of this.mediaStream?.getTracks() ?? []) {
      track.stop();
    }
    this.audioContext?.close().catch(() => {
      /* closing an already-closed context is harmless */
    });
    this.sourceNode = null;
    this.analyser = null;
    this.mediaStream = null;
    this.audioContext = null;
  }

  /**
   * Fills `out` with the most recent microphone samples spanning `windowSeconds`
   * of real time, resampled to `out.length` points. A level/slope trigger search
   * stabilises the displayed waveform. Values are in [-1, 1] and treated as volts
   * by the oscilloscope. When no live signal is available, `out` is zeroed.
   *
   * `windowSeconds` beyond {@link maxWindowSeconds} cannot be honoured — the
   * samples simply do not exist — so the capture is clamped. Callers are expected
   * to hold their timebase inside that limit (the model does) rather than let a
   * graticule claim time the capture does not hold.
   *
   * @returns true when a trigger event was found in the captured samples. The
   *   model uses this to decide whether a `normal` / `single` sweep may update;
   *   a flat line (no microphone) never counts as triggered.
   */
  public fillTrace(
    out: Float32Array,
    windowSeconds: number,
    level = 0,
    slope: "rising" | "falling" = "rising",
    options: FillTraceOptions = {},
  ): boolean {
    const { envelope, clean } = options;
    const analyser = this.analyser;
    if (!analyser) {
      out.fill(0);
      clean?.fill(0);
      envelope?.min.fill(0);
      envelope?.max.fill(0);
      return false;
    }

    analyser.getFloatTimeDomainData(this.timeData);
    if (options.acCoupled) {
      applyAcCoupling(this.timeData, this.sampleRate);
    }
    const total = this.timeData.length;
    const windowSamples = Math.min(total, Math.max(2, roundSymmetric(windowSeconds * this.sampleRate)));

    // The window starts `lead` samples before the crossing: half a window, plus the
    // horizontal shift. Searching every crossing whose whole window fits in the buffer —
    // rather than a fixed slice of its front — keeps the search open as the window grows,
    // so NORMAL and SINGLE still trigger on the slowest sweeps the analyser can fill.
    const lead =
      Math.floor(windowSamples / 2) + roundSymmetric((options.horizontalShiftSeconds ?? 0) * this.sampleRate);
    const searchFrom = Math.max(1, lead);
    const searchTo = Math.min(total - 1, total - windowSamples + lead);

    let start = lead;
    let triggered = false;
    for (let i = searchFrom; i <= searchTo; i++) {
      const prev = this.timeData[i - 1] ?? 0;
      const curr = this.timeData[i] ?? 0;
      const crossed = slope === "rising" ? prev < level && curr >= level : prev > level && curr <= level;
      if (crossed) {
        start = i;
        triggered = true;
        break;
      }
    }

    // Indices are clamped, so a window longer than the acquisition memory simply repeats
    // the edge samples rather than reading past the buffer.
    const first = start - lead;
    const sampleAt = (index: number): number => this.timeData[Math.max(0, Math.min(total - 1, index))] ?? 0;
    const perColumn = (windowSamples - 1) / Math.max(1, out.length - 1);
    for (let j = 0; j < out.length; j++) {
      out[j] = sampleAt(first + roundSymmetric(j * perColumn));
      if (envelope) {
        let min = Number.POSITIVE_INFINITY;
        let max = Number.NEGATIVE_INFINITY;
        const to = first + roundSymmetric((j + 0.5) * perColumn);
        for (let i = first + roundSymmetric((j - 0.5) * perColumn); i <= to; i++) {
          const v = sampleAt(i);
          min = Math.min(min, v);
          max = Math.max(max, v);
        }
        envelope.min[j] = min;
        envelope.max[j] = max;
      }
    }

    if (clean) {
      const center = first + (windowSamples - 1) / 2;
      const span = Math.min(windowSamples - 1, (options.cleanWindowSeconds ?? windowSeconds) * this.sampleRate);
      for (let j = 0; j < clean.length; j++) {
        const position = center + (j / (clean.length - 1) - 0.5) * span;
        const index = Math.floor(position);
        const v = sampleAt(index);
        clean[j] = v + (position - index) * (sampleAt(index + 1) - v);
      }
    }
    return triggered;
  }

  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    this.requestGeneration++;
    this.teardown();
    this.statusProperty.dispose();
  }
}

OscilloscopeNamespace.register("AudioInput", AudioInput);
