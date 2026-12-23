/**
 * OscilloscopeModel.ts
 *
 * Top-level model for the oscilloscope screen. It owns:
 *   - two vertical input {@link Channel}s (CH1, CH2), each with volts/div,
 *     position, coupling, invert, on/off, and a BNC {@link ChannelInput} patch
 *   - a {@link FunctionGenerator} with dual outputs A (in-phase) and B (phase)
 *   - an {@link AudioInput} (live microphone), patchable into either channel
 *   - the horizontal system (time/div, position, ×10 magnify)
 *   - the {@link Trigger} system (source, level, slope, mode)
 *   - display options: Y-T vs X-Y vs FFT, persistence, and a CH1±CH2 math trace
 *   - a run/stop clock ({@link TimeModel}) — when stopped, the trace freezes
 *
 * Each frame the view calls {@link refresh} to take a new sweep, then reads the
 * {@link ChannelCapture}s to draw and measure. A capture keeps the settings it was taken
 * with, and all buffers are reused between frames.
 */

import {
  BooleanProperty,
  Emitter,
  Multilink,
  NumberProperty,
  StringUnionProperty,
  type TReadOnlyProperty,
} from "scenerystack/axon";
import type { TModel } from "scenerystack/joist";
import { TimeModel } from "../../common/TimeModel.js";
import {
  CURSOR_TIME_RANGE,
  CURSOR_VOLT_RANGE,
  FREE_RUN_DIVISIONS_PER_SECOND,
  HORIZONTAL_DIVISIONS,
  LINE_FREQUENCY,
  LINE_SWEEPS_PER_SECOND,
  MEASUREMENT_MIN_SAMPLES_PER_CYCLE,
  MEASUREMENT_SAMPLE_COUNT,
  SCOPE_DEFAULT_DELAY,
  SCOPE_DEFAULT_DELAYED_TIME_PER_DIV,
  SCOPE_DEFAULT_FOCUS,
  SCOPE_DEFAULT_INTENSITY,
  SCOPE_DEFAULT_TIME_PER_DIV,
  SCOPE_DEFAULT_VOLTS_PER_DIV,
  SCOPE_DELAY_RANGE,
  SCOPE_FOCUS_RANGE,
  SCOPE_HORIZONTAL_POSITION_RANGE,
  SCOPE_INTENSITY_RANGE,
  SCOPE_MAGNIFY_FACTOR,
  SCOPE_TIME_PER_DIV_RANGE,
  SCOPE_TIME_PER_DIV_STEPS,
  TRACE_MIN_SAMPLES_PER_CYCLE,
  TRACE_SAMPLE_COUNT,
  TRIGGER_SEARCH_STEPS,
  VERTICAL_DIVISIONS,
} from "../../OscilloscopeConstants.js";
import OscilloscopeNamespace from "../../OscilloscopeNamespace.js";
import { AudioInput } from "./AudioInput.js";
import { Channel } from "./Channel.js";
import { ChannelCapture, type SweepTiming } from "./ChannelCapture.js";
import type { ChannelInput, SignalJack } from "./ChannelInput.js";
import { createEnvelope, type Envelope, fillPeriodicEnvelope } from "./Envelope.js";
import { FunctionGenerator } from "./FunctionGenerator.js";
import type { GeneratorSignal } from "./GeneratorSignal.js";
import { Trigger } from "./Trigger.js";

/**
 * How the display plots the channels: Y versus time, CH1 (X) versus CH2 (Y), or
 * the frequency spectrum (FFT) of the primary channel.
 */
const DISPLAY_MODES = ["yt", "xy", "fft"] as const;
export type DisplayMode = (typeof DISPLAY_MODES)[number];

/** The optional CH1±CH2 math trace. */
export const MATH_MODES = ["off", "add", "subtract"] as const;
export type MathMode = (typeof MATH_MODES)[number];

/**
 * Delayed-sweep (second timebase) display mode:
 *   - `off`         — a single main sweep
 *   - `intensified` — the main sweep, with the delayed window brightened on it
 *   - `delayed`     — the delayed window, zoomed to the delayed time/div
 */
export const DELAYED_SWEEP_MODES = ["off", "intensified", "delayed"] as const;
export type DelayedSweepMode = (typeof DELAYED_SWEEP_MODES)[number];

/** The largest entry of `steps` that does not exceed `limit` (the smallest if none does). */
function largestStepAtMost(steps: readonly number[], limit: number): number {
  let best: number | null = null;
  let smallest = steps[0] ?? limit;
  for (const step of steps) {
    if (step < smallest) {
      smallest = step;
    }
    if (step <= limit && (best === null || step > best)) {
      best = step;
    }
  }
  return best ?? smallest;
}

/** Bisection steps that pin a trigger crossing down to floating-point resolution. */
const CROSSING_REFINEMENT_STEPS = 60;

/** Bisects the crossing known to lie in (before, after], returning the first instant past it. */
function refineCrossing(
  sampler: (t: number) => number,
  level: number,
  rising: boolean,
  before: number,
  after: number,
): number {
  let low = before;
  let high = after;
  for (let step = 0; step < CROSSING_REFINEMENT_STEPS; step++) {
    const middle = (low + high) / 2;
    const v = sampler(middle);
    if (rising ? v >= level : v <= level) {
      high = middle;
    } else {
      low = middle;
    }
  }
  return high;
}

/** The trigger comparator's threshold and edge, on a channel before its invert switch. */
type TriggerView = {
  readonly level: number;
  readonly rising: boolean;
};

export type OscilloscopeModelOptions = {
  /** Preference-owned "inject noise" toggle; the generator reads it live. */
  noiseEnabledProperty?: TReadOnlyProperty<boolean>;
  /** Preference-owned noise amplitude (volts). */
  noiseAmplitudeProperty?: TReadOnlyProperty<number>;
};

export class OscilloscopeModel implements TModel {
  /** Run/Stop clock. Starts running so the trace is live on load. */
  public readonly timer = new TimeModel({ initiallyPlaying: true });

  /** The synthetic-signal source (outputs A and B). */
  public readonly functionGenerator: FunctionGenerator;

  /** The live-microphone source. */
  public readonly audioInput = new AudioInput();

  /** Vertical channel 1 — starts patched to function-generator output A. */
  public readonly ch1 = new Channel({
    index: 1,
    initiallyEnabled: true,
    initialVoltsPerDivision: SCOPE_DEFAULT_VOLTS_PER_DIV,
    initialInput: "functionGeneratorA",
  });

  /** Vertical channel 2 (off and unpatched by default, like a real scope). */
  public readonly ch2 = new Channel({
    index: 2,
    initiallyEnabled: false,
    initialVoltsPerDivision: SCOPE_DEFAULT_VOLTS_PER_DIV,
    initialInput: "none",
  });

  /** The trigger system. */
  public readonly trigger = new Trigger();

  /** Horizontal sensitivity, in seconds per division. */
  public readonly timePerDivisionProperty: NumberProperty;

  /** Horizontal trace position (offset), in divisions. */
  public readonly horizontalPositionProperty = new NumberProperty(0, {
    range: SCOPE_HORIZONTAL_POSITION_RANGE,
  });

  /** Whether the ×10 horizontal magnifier is engaged. */
  public readonly magnifyProperty = new BooleanProperty(false);

  /** Delayed-sweep (second timebase) display mode. */
  public readonly delayedSweepModeProperty = new StringUnionProperty<DelayedSweepMode>("off", {
    validValues: [...DELAYED_SWEEP_MODES],
  });

  /** Position of the delay marker on the main sweep, in divisions from the left edge. */
  public readonly delayProperty = new NumberProperty(SCOPE_DEFAULT_DELAY, {
    range: SCOPE_DELAY_RANGE,
  });

  /** Delayed timebase sensitivity, in seconds per division (the zoom of the delayed slice). */
  public readonly delayedTimePerDivisionProperty = new NumberProperty(SCOPE_DEFAULT_DELAYED_TIME_PER_DIV, {
    range: SCOPE_TIME_PER_DIV_RANGE,
    units: "s",
  });

  /** Y-T versus X-Y versus FFT display. */
  public readonly displayModeProperty = new StringUnionProperty<DisplayMode>("yt", {
    validValues: [...DISPLAY_MODES],
  });

  /** Whether previous sweeps linger (afterglow / persistence). */
  public readonly persistenceProperty = new BooleanProperty(false);

  /** CRT beam intensity (trace brightness), 0.2–1. */
  public readonly intensityProperty = new NumberProperty(SCOPE_DEFAULT_INTENSITY, {
    range: SCOPE_INTENSITY_RANGE,
  });

  /** CRT beam focus: 1 draws a sharp hairline, lower values defocus (thicken) it. */
  public readonly focusProperty = new NumberProperty(SCOPE_DEFAULT_FOCUS, {
    range: SCOPE_FOCUS_RANGE,
  });

  /**
   * Whether BEAM FIND is engaged: overrides intensity to full and pulls an
   * off-screen trace back inside the graticule, matching a scope's beam-finder key.
   */
  public readonly beamFinderProperty = new BooleanProperty(false);

  /** The CH1±CH2 math trace mode. */
  public readonly mathModeProperty = new StringUnionProperty<MathMode>("off", {
    validValues: [...MATH_MODES],
  });

  /** Whether the draggable measurement cursors are shown. */
  public readonly cursorsEnabledProperty = new BooleanProperty(false);

  // Cursor positions. Time cursors are in horizontal divisions from the left
  // edge; voltage cursors are in vertical divisions from screen center (up +).
  public readonly cursorTime1Property = new NumberProperty(HORIZONTAL_DIVISIONS * 0.3, {
    range: CURSOR_TIME_RANGE,
  });
  public readonly cursorTime2Property = new NumberProperty(HORIZONTAL_DIVISIONS * 0.7, {
    range: CURSOR_TIME_RANGE,
  });
  public readonly cursorVolt1Property = new NumberProperty(VERTICAL_DIVISIONS * 0.25, {
    range: CURSOR_VOLT_RANGE,
  });
  public readonly cursorVolt2Property = new NumberProperty(-VERTICAL_DIVISIONS * 0.25, {
    range: CURSOR_VOLT_RANGE,
  });

  /** Fires when a SINGLE capture has landed. */
  public readonly singleCapturedEmitter = new Emitter();

  /** What each channel recorded on the last accepted sweep. */
  public readonly ch1Capture = new ChannelCapture();
  public readonly ch2Capture = new ChannelCapture();

  private readonly mathBuffer = new Float32Array(TRACE_SAMPLE_COUNT);
  private readonly mathColumns = createEnvelope(TRACE_SAMPLE_COUNT);
  private mathColumnsStale = true;

  // Microphone samples land here first: the audio path only discovers whether it
  // triggered as a side effect of resampling, so a held (untriggered) normal or
  // single sweep must not have already overwritten the committed capture.
  private readonly audioScratchTrace = new Float32Array(TRACE_SAMPLE_COUNT);
  private readonly audioScratchClean = new Float32Array(MEASUREMENT_SAMPLE_COUNT);
  private readonly audioScratchEnvelope = createEnvelope(TRACE_SAMPLE_COUNT);

  private capturedTiming: SweepTiming = {
    triggerSeconds: 0,
    startSeconds: 0,
    windowSeconds: 1,
    traceWindowSeconds: 1,
    cleanWindowSeconds: 1,
  };

  private triggerOffsetSeconds = 0;

  /** Where an untriggered sweep starts on the generator's time axis; drifts while running. */
  private freeRunSeconds = 0;

  /** Running time, which picks the mains cycle a LINE sweep starts on. */
  private lineClockSeconds = 0;

  private syncingPatch = false;
  private clampingTimebase = false;

  public constructor(providedOptions?: OscilloscopeModelOptions) {
    this.functionGenerator = new FunctionGenerator(
      providedOptions?.noiseEnabledProperty,
      providedOptions?.noiseAmplitudeProperty,
    );

    this.timePerDivisionProperty = new NumberProperty(SCOPE_DEFAULT_TIME_PER_DIV, {
      range: SCOPE_TIME_PER_DIV_RANGE,
      units: "s",
    });

    // Exclusive occupancy: each source jack feeds at most one BNC.
    this.ch1.inputProperty.link((input) => this.enforceExclusivePatch(this.ch1, input));
    this.ch2.inputProperty.link((input) => this.enforceExclusivePatch(this.ch2, input));

    // Acquire / release the microphone whenever either channel is patched to it.
    Multilink.multilink([this.ch1.inputProperty, this.ch2.inputProperty], (a, b) => {
      if (a === "microphone" || b === "microphone") {
        this.audioInput.start().catch(() => {
          /* unreachable — start() catches all failures and sets statusProperty */
        });
      } else {
        this.audioInput.stop();
      }
    });

    // The microphone's acquisition memory is finite, so the sweep it can fill is
    // too. Hold the timebase inside that limit rather than letting the graticule
    // claim more time than the capture actually holds.
    Multilink.multilink(
      [
        this.ch1.inputProperty,
        this.ch2.inputProperty,
        this.timePerDivisionProperty,
        this.magnifyProperty,
        this.audioInput.statusProperty,
      ],
      () => this.enforceMicrophoneTimebase(),
    );

    this.trigger.modeProperty.link((mode) => {
      if (mode === "single") {
        this.trigger.arm();
      }
    });

    // Invert and math only rework what is already recorded, so they act on a stopped trace.
    this.ch1.invertedProperty.link((inverted) => {
      this.ch1Capture.setInverted(inverted);
      this.updateMath();
    });
    this.ch2.invertedProperty.link((inverted) => {
      this.ch2Capture.setInverted(inverted);
      this.updateMath();
    });
    this.mathModeProperty.lazyLink(() => this.updateMath());

    this.timer.isPlayingProperty.link((isPlaying) => {
      if (isPlaying && this.trigger.modeProperty.value === "single") {
        this.trigger.arm();
      }
    });
  }

  /** Channel 1 or 2 by index. */
  public channel(index: 1 | 2): Channel {
    return index === 1 ? this.ch1 : this.ch2;
  }

  /** Which channel (if any) currently owns this source jack. */
  public channelForJack(jack: SignalJack): Channel | null {
    if (this.ch1.inputProperty.value === jack) {
      return this.ch1;
    }
    if (this.ch2.inputProperty.value === jack) {
      return this.ch2;
    }
    return null;
  }

  /**
   * Patch `jack` into `channelIndex`, clearing any other channel that held it
   * and disconnecting whatever was previously on this BNC.
   */
  public connectJack(channelIndex: 1 | 2, jack: SignalJack): void {
    this.channel(channelIndex).inputProperty.value = jack;
  }

  /** Unplug the BNC for the given channel. */
  public disconnectChannel(channelIndex: 1 | 2): void {
    this.channel(channelIndex).inputProperty.value = "none";
  }

  /** True when either channel is patched to the microphone. */
  public get microphoneInUse(): boolean {
    return this.ch1.inputProperty.value === "microphone" || this.ch2.inputProperty.value === "microphone";
  }

  /**
   * The longest time/div the microphone can honestly fill, given that an
   * `AnalyserNode` only hands back a fixed number of the most recent samples.
   * Beyond this the graticule would be labelling time the capture does not hold,
   * so {@link enforceMicrophoneTimebase} clamps the knob to it instead.
   */
  public get microphoneMaxTimePerDivision(): number {
    const perDivision = this.audioInput.maxWindowSeconds / HORIZONTAL_DIVISIONS;
    return perDivision * (this.magnifyProperty.value ? SCOPE_MAGNIFY_FACTOR : 1);
  }

  /**
   * Arms and starts a single-shot capture, as the front-panel SINGLE key does:
   * select SINGLE, arm, and make sure the sweep clock runs so the next trigger
   * event lands. Pressing SINGLE again re-arms a scope that already stopped.
   */
  public captureSingle(): void {
    this.trigger.modeProperty.value = "single";
    this.trigger.arm();
    this.timer.isPlayingProperty.value = true;
  }

  public get sampleCount(): number {
    return this.ch1Capture.trace.length;
  }

  public get effectiveTimePerDivision(): number {
    return this.timePerDivisionProperty.value / (this.magnifyProperty.value ? SCOPE_MAGNIFY_FACTOR : 1);
  }

  public get timeWindow(): number {
    return this.effectiveTimePerDivision * HORIZONTAL_DIVISIONS;
  }

  /**
   * Whether the delayed timebase is being displayed (the zoomed slice). The
   * microphone path has no analytic pre-roll to sample outside its capture, so the
   * delayed sweep is a generator/analytic feature and is inert while a mic is patched.
   */
  public get delayedActive(): boolean {
    return this.delayedSweepModeProperty.value === "delayed" && !this.microphoneInUse;
  }

  /** Time spanned by the delayed sweep across the whole graticule, in seconds. */
  public get delayedWindow(): number {
    return this.delayedTimePerDivisionProperty.value * HORIZONTAL_DIVISIONS;
  }

  /** How far the trigger point is moved right of the screen center, in seconds. */
  private get horizontalShiftSeconds(): number {
    return this.horizontalPositionProperty.value * this.effectiveTimePerDivision;
  }

  /** The delay from the trigger to the start of the delayed window, in seconds. */
  public get delaySeconds(): number {
    const mainDivisions = this.delayProperty.value - HORIZONTAL_DIVISIONS / 2;
    return mainDivisions * this.effectiveTimePerDivision - this.horizontalShiftSeconds;
  }

  /** Time of the left edge of the screen relative to the trigger, for the current settings. */
  public get displayedStartSeconds(): number {
    return this.delayedActive ? this.delaySeconds : -0.5 * this.timeWindow - this.horizontalShiftSeconds;
  }

  /** Seconds per division of whatever sweep is currently on screen (main or delayed). */
  public get displayedTimePerDivision(): number {
    return this.delayedActive ? this.delayedTimePerDivisionProperty.value : this.effectiveTimePerDivision;
  }

  /** Time spanned by whatever sweep is currently on screen, in seconds. */
  public get displayedTimeWindow(): number {
    return this.delayedActive ? this.delayedWindow : this.timeWindow;
  }

  /** Timing of the sweep held in the captures. */
  public get sweepTiming(): SweepTiming {
    return this.capturedTiming;
  }

  public get ch1Trace(): Float32Array {
    return this.ch1Capture.trace;
  }

  public get ch2Trace(): Float32Array {
    return this.ch2Capture.trace;
  }

  private get primaryIsCh1(): boolean {
    return this.ch1.enabledProperty.value || !this.ch2.enabledProperty.value;
  }

  public get primaryChannel(): Channel {
    return this.primaryIsCh1 ? this.ch1 : this.ch2;
  }

  public get primaryCapture(): ChannelCapture {
    return this.primaryIsCh1 ? this.ch1Capture : this.ch2Capture;
  }

  public get mathTrace(): Float32Array {
    return this.mathBuffer;
  }

  public get ch1CleanTrace(): Float32Array {
    return this.ch1Capture.clean;
  }

  /**
   * Takes a new sweep from the current model state. Call once per frame.
   *
   * Honours the trigger mode, as a bench scope does:
   *   - `auto`   — sweeps even without a trigger event (free-running baseline)
   *   - `normal` — holds the last captured sweep until a trigger event arrives
   *   - `single` — captures one triggered sweep, then stops the sweep clock
   */
  public refresh(): void {
    const triggerMode = this.trigger.modeProperty.value;
    const triggered = this.acquireTrigger();

    if (!triggered && triggerMode !== "auto") {
      return;
    }

    if (triggerMode === "single" && !this.trigger.armedProperty.value) {
      return;
    }

    // Both channels are recorded whether or not they are shown, so turning one on (or
    // turning math on) while stopped shows what it really carried.
    this.capturedTiming = this.computeSweepTiming();
    this.recordChannel(this.ch1, this.ch1Capture);
    this.recordChannel(this.ch2, this.ch2Capture);
    this.updateMath();

    if (triggerMode === "single") {
      this.trigger.armedProperty.value = false;
      this.timer.isPlayingProperty.value = false;
      this.singleCapturedEmitter.emit();
    }
  }

  /** The timing of a sweep taken now, starting from the current trigger offset. */
  private computeSweepTiming(): SweepTiming {
    const windowSeconds = this.displayedTimeWindow;
    let traceWindowSeconds = windowSeconds;
    let cleanWindowSeconds = windowSeconds;

    if (this.microphoneInUse) {
      // Keep the measurement record at or above the microphone's own sample rate.
      cleanWindowSeconds = Math.min(windowSeconds, (MEASUREMENT_SAMPLE_COUNT - 1) / this.audioInput.samplesPerSecond);
    } else if (this.functionGenerator.waveformProperty.value !== "noise") {
      const frequency = this.functionGenerator.frequencyProperty.value;
      traceWindowSeconds = Math.min(
        windowSeconds,
        (TRACE_SAMPLE_COUNT - 1) / (TRACE_MIN_SAMPLES_PER_CYCLE * frequency),
      );
      cleanWindowSeconds = Math.min(
        windowSeconds,
        (MEASUREMENT_SAMPLE_COUNT - 1) / (MEASUREMENT_MIN_SAMPLES_PER_CYCLE * frequency),
      );
    }
    return {
      triggerSeconds: this.triggerOffsetSeconds,
      startSeconds: this.displayedStartSeconds,
      windowSeconds,
      traceWindowSeconds,
      cleanWindowSeconds,
    };
  }

  /** Recomputes the math trace from the recorded channels. */
  private updateMath(): void {
    const mode = this.mathModeProperty.value;
    this.mathColumnsStale = true;
    if (mode === "off") {
      return;
    }
    const a = this.ch1Capture.trace;
    const b = this.ch2Capture.trace;
    const sign = mode === "add" ? 1 : -1;
    for (let i = 0; i < this.mathBuffer.length; i++) {
      this.mathBuffer[i] = (a[i] ?? 0) + sign * (b[i] ?? 0);
    }
  }

  /** The math trace's envelope across the screen, or null when the trace resolves the signal. */
  public getMathEnvelope(): Envelope | null {
    const capture1 = this.ch1Capture;
    const capture2 = this.ch2Capture;
    const envelope1 = capture1.getEnvelope();
    const envelope2 = capture2.getEnvelope();
    if (!(envelope1 || envelope2)) {
      return null;
    }
    if (!this.mathColumnsStale) {
      return this.mathColumns;
    }
    this.mathColumnsStale = false;

    const add = this.mathModeProperty.value === "add";
    const rate = (capture1.signal ?? capture2.signal)?.repetitionRate ?? 0;
    if (rate > 0 && capture1.input !== "microphone" && capture2.input !== "microphone") {
      // Both outputs share one time axis, so their sum has to be sampled as a whole.
      const { triggerSeconds, startSeconds, windowSeconds } = this.capturedTiming;
      fillPeriodicEnvelope(
        this.mathColumns,
        (t) => capture1.voltageAt(t) + (add ? 1 : -1) * capture2.voltageAt(t),
        rate,
        triggerSeconds + startSeconds,
        windowSeconds,
        () => capture1.noiseSample() + capture2.noiseSample(),
      );
      return this.mathColumns;
    }

    // Independent signals: any pair of values within a column can coincide.
    const { min, max } = this.mathColumns;
    const low1 = envelope1?.min ?? capture1.trace;
    const high1 = envelope1?.max ?? capture1.trace;
    const low2 = envelope2?.min ?? capture2.trace;
    const high2 = envelope2?.max ?? capture2.trace;
    for (let i = 0; i < min.length; i++) {
      min[i] = (low1[i] ?? 0) + (add ? (low2[i] ?? 0) : -(high2[i] ?? 0));
      max[i] = (high1[i] ?? 0) + (add ? (high2[i] ?? 0) : -(low2[i] ?? 0));
    }
    return this.mathColumns;
  }

  /**
   * Runs the trigger comparator for this frame, recapturing the microphone along
   * the way (it can only report whether it triggered as a side effect of
   * resampling), and leaves {@link triggerOffsetSeconds} set for the sweep.
   *
   * @returns whether a trigger event was found — `auto` sweeps anyway, `normal`
   *   and `single` hold their last capture. Without one the offset drifts with running
   *   time, so an untriggered trace does not stand still.
   */
  private acquireTrigger(): boolean {
    const source = this.trigger.sourceProperty.value;
    const holdoff = this.trigger.holdoffProperty.value;
    this.triggerOffsetSeconds = this.freeRunSeconds;

    // A channel source (CH1/CH2) watches what that channel displays, so the
    // front-panel level and slope are mapped through its coupling and invert. LINE
    // and EXT are their own reference signals and use no channel.
    const sourceChannel = source === "ch1" ? this.ch1 : source === "ch2" ? this.ch2 : null;
    const sourceIsMic = sourceChannel?.inputProperty.value === "microphone";
    const channelView = sourceChannel ? this.triggerViewFor(sourceChannel) : null;

    // Resample the microphone whenever it is patched, regardless of the trigger
    // source — a channel may be holding the mic even when LINE/EXT drives the
    // sweep. Only when the mic *is* the trigger source do its level/slope matter.
    const microphoneChannel = this.channelForJack("microphone");
    const audioTriggered = microphoneChannel
      ? this.audioInput.fillTrace(
          this.audioScratchTrace,
          this.timeWindow,
          sourceIsMic ? (channelView?.level ?? 0) : 0,
          sourceIsMic && channelView?.rising === false ? "falling" : "rising",
          {
            horizontalShiftSeconds: this.horizontalShiftSeconds,
            acCoupled: microphoneChannel.couplingProperty.value === "AC",
            envelope: this.audioScratchEnvelope,
            clean: this.audioScratchClean,
            cleanWindowSeconds: this.computeSweepTiming().cleanWindowSeconds,
          },
        )
      : false;

    const rising = this.trigger.slopeProperty.value === "rising";
    const fg = this.functionGenerator;

    if (source === "line") {
      // Trigger on the internal AC-mains reference (a fixed sine). A signal
      // harmonically related to the mains stands still; an unrelated one rolls.
      const offset = this.computeCrossingOffset(
        (t) => Math.sin(2 * Math.PI * LINE_FREQUENCY * t),
        1 / LINE_FREQUENCY,
        0,
        rising,
        holdoff,
      );
      if (offset === null) {
        return false;
      }
      // Each sweep starts on a later mains cycle.
      const mainsCycles = Math.floor(this.lineClockSeconds * LINE_SWEEPS_PER_SECOND);
      this.triggerOffsetSeconds = offset + mainsCycles / LINE_FREQUENCY;
      return true;
    }

    if (source === "ext") {
      // Trigger on the generator's own output A as an external sync, independent of
      // any channel's coupling/invert, using the raw front-panel level.
      const f = fg.frequencyProperty.value;
      if (f <= 0) {
        return false;
      }
      const offset = this.computeCrossingOffset(
        (t) => fg.cleanVoltageAt(t, 0),
        1 / f,
        this.trigger.levelProperty.value,
        rising,
        holdoff,
      );
      this.triggerOffsetSeconds = offset ?? this.freeRunSeconds;
      return offset !== null;
    }

    // Channel source (CH1/CH2). A grounded channel has no signal to trigger on.
    if (!(sourceChannel && channelView)) {
      return false;
    }
    if (sourceIsMic) {
      return audioTriggered;
    }
    // Unpatched trigger source: free-run in auto; hold otherwise.
    if (sourceChannel.inputProperty.value === "none") {
      return false;
    }
    const signal = this.createGeneratorSignal(sourceChannel);
    const offset = this.computeCrossingOffset(
      (t) => signal.voltageAt(t),
      1 / fg.frequencyProperty.value,
      channelView.level,
      channelView.rising,
      holdoff,
    );
    this.triggerOffsetSeconds = offset ?? this.freeRunSeconds;
    return offset !== null;
  }

  private enforceExclusivePatch(changed: Channel, input: ChannelInput): void {
    if (this.syncingPatch || input === "none") {
      return;
    }
    const other = changed === this.ch1 ? this.ch2 : this.ch1;
    if (other.inputProperty.value === input) {
      this.syncingPatch = true;
      other.inputProperty.value = "none";
      this.syncingPatch = false;
    }
  }

  /**
   * Maps the front-panel trigger level and slope — which the user sets against the
   * trace *as drawn*, via the on-screen marker — onto the channel's coupled signal,
   * which is the drawn trace before the invert switch. Without this an inverted channel
   * would fire its "rising" trigger on a visibly falling edge.
   *
   * @returns null for a grounded channel, which has no signal to trigger on
   */
  private triggerViewFor(channel: Channel): TriggerView | null {
    if (channel.couplingProperty.value === "GND") {
      return null;
    }
    const inverted = channel.invertedProperty.value;
    const risingOnScreen = this.trigger.slopeProperty.value === "rising";
    return {
      level: (inverted ? -1 : 1) * this.trigger.levelProperty.value,
      rising: inverted ? !risingOnScreen : risingOnScreen,
    };
  }

  /**
   * Pulls the timebase back inside {@link microphoneMaxTimePerDivision} whenever the
   * microphone is patched, snapping down to the next 1-2-5 detent so the knob keeps
   * reading a real switch position.
   *
   * The write is deferred: this runs from a multilink on `timePerDivisionProperty`
   * (and the rotary switch writes that Property from its index listener), and axon
   * asserts if a Property is set while it is already notifying.
   */
  private enforceMicrophoneTimebase(): void {
    if (this.clampingTimebase || !this.microphoneInUse) {
      return;
    }
    const limit = this.microphoneMaxTimePerDivision;
    if (this.timePerDivisionProperty.value <= limit) {
      return;
    }
    this.clampingTimebase = true;
    queueMicrotask(() => {
      try {
        if (!this.microphoneInUse) {
          return;
        }
        const deferredLimit = this.microphoneMaxTimePerDivision;
        if (this.timePerDivisionProperty.value > deferredLimit) {
          this.timePerDivisionProperty.value = largestStepAtMost([...SCOPE_TIME_PER_DIV_STEPS], deferredLimit);
        }
      } finally {
        this.clampingTimebase = false;
      }
    });
  }

  /** The generator output patched into `channel`, through that channel's coupling. */
  private createGeneratorSignal(channel: Channel): GeneratorSignal {
    const phase = channel.inputProperty.value === "functionGeneratorB" ? this.functionGenerator.phaseProperty.value : 0;
    return this.functionGenerator.createSignal(phase, channel.couplingProperty.value === "AC");
  }

  private recordChannel(channel: Channel, capture: ChannelCapture): void {
    const input = channel.inputProperty.value;
    if (input === "none" || channel.couplingProperty.value === "GND") {
      capture.recordFlat(input, this.capturedTiming);
    } else if (input === "microphone") {
      capture.recordMicrophone(
        {
          trace: this.audioScratchTrace,
          clean: this.audioScratchClean,
          envelope: this.audioScratchEnvelope,
          needsEnvelope: this.timeWindow * this.audioInput.samplesPerSecond > TRACE_SAMPLE_COUNT - 1,
        },
        this.capturedTiming,
      );
    } else {
      capture.recordGenerator(input, this.createGeneratorSignal(channel), this.capturedTiming);
    }
  }

  /**
   * Finds the sweep origin: the time (within one `period`) at which `sampler`
   * crosses `level` on the selected edge, refined by bisection so that a jump (a square
   * edge) is located as exactly as a smooth crossing.
   *
   * Holdoff models a bench scope's trigger holdoff: after an accepted trigger the
   * comparator ignores crossings for `holdoff` seconds, so the first crossing at
   * or after `holdoff` (modulo the period) becomes the trigger. On a waveform with
   * a single edge per cycle this simply skips whole periods and lands on the same
   * phase — the display is unchanged, exactly as on a real scope with a simple
   * repetitive signal. On a waveform with several edges per cycle it selects a
   * later edge, which is what stabilizes the display.
   *
   * `sampler` is assumed periodic with `period`, so the search seeds its previous
   * sample from one step *before* t = 0 (equivalently, `period − dt`). That catches
   * a crossing sitting exactly on the period boundary — e.g. a sine that starts on
   * its own rising zero-crossing, whose next rising crossing lands where floating
   * point makes sin(2π) a hair negative and a t=0-seeded scan would step right past.
   *
   * @returns the crossing time in seconds on [0, period), or null when none occurs.
   */
  private computeCrossingOffset(
    sampler: (t: number) => number,
    period: number,
    level: number,
    rising: boolean,
    holdoff: number,
  ): number | null {
    if (!(period > 0)) {
      return null;
    }
    const hold = holdoff > 0 ? holdoff % period : 0;
    const dt = period / TRIGGER_SEARCH_STEPS;
    let firstCrossing: number | null = null;
    let afterHoldoff: number | null = null;

    let prev = sampler(-dt);
    for (let i = 0; i < TRIGGER_SEARCH_STEPS; i++) {
      const curr = sampler(i * dt);
      const crossed = rising ? prev < level && curr >= level : prev > level && curr <= level;
      if (crossed) {
        let tc = refineCrossing(sampler, level, rising, (i - 1) * dt, i * dt);
        if (tc < 0) {
          tc += period; // a boundary crossing wraps into [0, period)
        }
        if (firstCrossing === null) {
          firstCrossing = tc;
        }
        if (afterHoldoff === null && tc >= hold) {
          afterHoldoff = tc;
          break;
        }
      }
      prev = curr;
    }
    // Prefer the first post-holdoff crossing; fall back to the first crossing of
    // all (a full period later it, too, satisfies the holdoff — same phase).
    return afterHoldoff ?? firstCrossing;
  }

  public reset(): void {
    this.timer.reset();
    this.functionGenerator.reset();
    this.ch1.reset();
    this.ch2.reset();
    this.trigger.reset();
    this.timePerDivisionProperty.reset();
    this.horizontalPositionProperty.reset();
    this.magnifyProperty.reset();
    this.delayedSweepModeProperty.reset();
    this.delayProperty.reset();
    this.delayedTimePerDivisionProperty.reset();
    this.displayModeProperty.reset();
    this.persistenceProperty.reset();
    this.intensityProperty.reset();
    this.focusProperty.reset();
    this.beamFinderProperty.reset();
    this.mathModeProperty.reset();
    this.cursorsEnabledProperty.reset();
    this.cursorTime1Property.reset();
    this.cursorTime2Property.reset();
    this.cursorVolt1Property.reset();
    this.cursorVolt2Property.reset();
    this.freeRunSeconds = 0;
    this.lineClockSeconds = 0;
  }

  public step(dt: number): void {
    this.timer.step(dt);
    if (this.timer.isPlayingProperty.value) {
      this.freeRunSeconds += dt * FREE_RUN_DIVISIONS_PER_SECOND * this.displayedTimePerDivision;
      this.lineClockSeconds += dt;
    }
  }

  public dispose(): void {
    this.singleCapturedEmitter.dispose();
    this.timer.dispose();
    this.functionGenerator.dispose();
    this.audioInput.dispose();
    this.ch1.dispose();
    this.ch2.dispose();
    this.trigger.dispose();
    this.timePerDivisionProperty.dispose();
    this.horizontalPositionProperty.dispose();
    this.magnifyProperty.dispose();
    this.delayedSweepModeProperty.dispose();
    this.delayProperty.dispose();
    this.delayedTimePerDivisionProperty.dispose();
    this.displayModeProperty.dispose();
    this.persistenceProperty.dispose();
    this.intensityProperty.dispose();
    this.focusProperty.dispose();
    this.beamFinderProperty.dispose();
    this.mathModeProperty.dispose();
    this.cursorsEnabledProperty.dispose();
    this.cursorTime1Property.dispose();
    this.cursorTime2Property.dispose();
    this.cursorVolt1Property.dispose();
    this.cursorVolt2Property.dispose();
  }
}

OscilloscopeNamespace.register("OscilloscopeModel", OscilloscopeModel);
