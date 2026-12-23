/**
 * labActivities.ts
 *
 * Scripted classroom challenges that configure the scope and generator so a
 * student can practice a single bench skill (measure Vpp, get a Normal trigger,
 * find a harmonic, match a 90° Lissajous). Pure functions over the model — the
 * dialog just lists them and calls {@link apply}. Each starts from a full reset, so no
 * setting left over from earlier work can break it.
 */

import type { OscilloscopeModel } from "../model/OscilloscopeModel.js";

export type LabActivityId = "measureVpp" | "normalTrigger" | "thirdHarmonic" | "lissajous90";

export type LabActivity = {
  readonly id: LabActivityId;
  /** Applies the activity's starting instrument state. */
  readonly apply: (model: OscilloscopeModel) => void;
};

/**
 * Configure a clean square wave so students can count divisions for Vpp.
 * CH1 on, DC, ×1 probe, Auto trigger, Y-T.
 */
function applyMeasureVpp(model: OscilloscopeModel): void {
  model.reset();
  model.functionGenerator.waveformProperty.value = "square";
  model.functionGenerator.frequencyProperty.value = 200;
  model.functionGenerator.amplitudeProperty.value = 1;
  model.functionGenerator.offsetProperty.value = 0;
  model.functionGenerator.dutyCycleProperty.value = 0.5;
  model.ch1.voltsPerDivisionProperty.value = 0.5;
  model.timePerDivisionProperty.value = 0.001;
  model.trigger.modeProperty.value = "auto";
  model.trigger.levelProperty.value = 0;
}

/**
 * Put the trigger in Normal with the level above the peaks so the screen holds
 * until the student lowers the level onto the waveform.
 */
function applyNormalTrigger(model: OscilloscopeModel): void {
  model.reset();
  model.functionGenerator.waveformProperty.value = "sine";
  model.functionGenerator.frequencyProperty.value = 200;
  model.functionGenerator.amplitudeProperty.value = 1;
  model.functionGenerator.offsetProperty.value = 0;
  model.ch1.voltsPerDivisionProperty.value = 0.5;
  model.timePerDivisionProperty.value = 0.001;
  // Take one sweep of this signal first, so that is what the screen holds.
  model.trigger.modeProperty.value = "auto";
  model.refresh();
  model.trigger.modeProperty.value = "normal";
  model.trigger.slopeProperty.value = "rising";
  model.trigger.levelProperty.value = 1.5; // above ±1 V peaks → held until lowered
}

/**
 * Square wave in FFT mode so the odd-harmonic comb is visible; students hunt
 * for the third harmonic with frequency cursors.
 */
function applyThirdHarmonic(model: OscilloscopeModel): void {
  model.reset();
  model.functionGenerator.waveformProperty.value = "square";
  model.functionGenerator.frequencyProperty.value = 500;
  model.functionGenerator.amplitudeProperty.value = 1;
  model.functionGenerator.offsetProperty.value = 0;
  model.functionGenerator.dutyCycleProperty.value = 0.5;
  model.ch1.voltsPerDivisionProperty.value = 0.5;
  model.timePerDivisionProperty.value = 0.002;
  model.displayModeProperty.value = "fft";
  model.cursorsEnabledProperty.value = true;
  model.cursorTime1Property.value = 2;
  model.cursorTime2Property.value = 6;
  model.trigger.modeProperty.value = "auto";
}

/**
 * Dual-channel X-Y with OUT B at 90° for a circle Lissajous figure.
 */
function applyLissajous90(model: OscilloscopeModel): void {
  model.reset();
  model.functionGenerator.waveformProperty.value = "sine";
  model.functionGenerator.frequencyProperty.value = 200;
  model.functionGenerator.amplitudeProperty.value = 1;
  model.functionGenerator.offsetProperty.value = 0;
  model.functionGenerator.phaseProperty.value = 90;
  model.connectJack(2, "functionGeneratorB");
  model.ch2.enabledProperty.value = true;
  model.ch1.voltsPerDivisionProperty.value = 0.5;
  model.ch2.voltsPerDivisionProperty.value = 0.5;
  model.timePerDivisionProperty.value = 0.001; // two full cycles, so the figure closes
  model.displayModeProperty.value = "xy";
  model.trigger.modeProperty.value = "auto";
}

export const LAB_ACTIVITIES: readonly LabActivity[] = [
  { id: "measureVpp", apply: applyMeasureVpp },
  { id: "normalTrigger", apply: applyNormalTrigger },
  { id: "thirdHarmonic", apply: applyThirdHarmonic },
  { id: "lissajous90", apply: applyLissajous90 },
];
