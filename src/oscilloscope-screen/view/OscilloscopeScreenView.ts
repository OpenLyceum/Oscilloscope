/**
 * OscilloscopeScreenView.ts
 *
 * Top-level view for the oscilloscope screen. Lays out a TBS 1000C–inspired
 * front panel (soft/acquire, horizontal, trigger, vertical with Math/FFT and
 * BNCs) beside the CRT, with a distinct function-generator module and patch
 * cables into the channel inputs.
 *
 * Each animation frame it resamples the model (while running) and redraws the
 * traces; changing a control while stopped still rescales the frozen trace.
 */

import type { TProperty, TReadOnlyProperty } from "scenerystack/axon";
import { DerivedProperty, NumberProperty, Property } from "scenerystack/axon";
import { Bounds2 } from "scenerystack/dot";
import { optionize } from "scenerystack/phet-core";
import { Node } from "scenerystack/scenery";
import { ResetAllButton } from "scenerystack/scenery-phet";
import type { ScreenViewOptions } from "scenerystack/sim";
import { ScreenView } from "scenerystack/sim";
import { Utterance } from "scenerystack/utterance-queue";
import { downloadTextFile, triggerBlobDownload } from "../../common/downloadFile.js";
import { FLAT_RESET_ALL_BUTTON_OPTIONS } from "../../common/OscilloscopeButtonOptions.js";
import { StringManager } from "../../i18n/StringManager.js";
import {
  ACCESSIBLE_READOUT_INTERVAL,
  HORIZONTAL_DIVISIONS,
  MEASUREMENT_SAMPLE_COUNT,
  SCOPE_TIME_PER_DIV_STEPS,
  SCOPE_TRIGGER_LEVEL_RANGE,
  SCOPE_VOLTS_PER_DIV_STEPS,
  SCREEN_VIEW_MARGIN,
  SPECTRUM_BINS,
} from "../../OscilloscopeConstants.js";
import type { ChannelCapture } from "../model/ChannelCapture.js";
import type { OscilloscopeModel } from "../model/OscilloscopeModel.js";
import { spectrumMaxFrequency } from "../model/Spectrum.js";
import { CursorReadoutNode } from "./CursorReadoutNode.js";
import { DisplayControlPanel } from "./DisplayControlPanel.js";
import { HorizontalControlPanel } from "./HorizontalControlPanel.js";
import { LabActivitiesDialog } from "./LabActivitiesDialog.js";
import { MeasurementReadoutNode } from "./MeasurementReadoutNode.js";
import {
  estimateFallTime,
  estimateFrequency,
  estimatePhaseDegrees,
  estimateRiseTime,
  measureCycles,
  nearestStep,
} from "./measurementUtils.js";
import { OscilloscopeDisplayNode } from "./OscilloscopeDisplayNode.js";
import { OscilloscopeScreenSummaryContent } from "./OscilloscopeScreenSummaryContent.js";
import { PatchCableLayer } from "./PatchCableLayer.js";
import { SignalGeneratorPanel } from "./SignalGeneratorPanel.js";
import { SoftAcquirePanel } from "./SoftAcquirePanel.js";
import { TriggerControlPanel } from "./TriggerControlPanel.js";
import { VerticalControlPanel } from "./VerticalControlPanel.js";

const LAYOUT_BOUNDS = new Bounds2(0, 0, 1280, 800);

type OscilloscopeScreenViewSelfOptions = {
  showMeasurementsProperty: TProperty<boolean>;
};

export type OscilloscopeScreenViewOptions = OscilloscopeScreenViewSelfOptions & ScreenViewOptions;

export class OscilloscopeScreenView extends ScreenView {
  private readonly model: OscilloscopeModel;
  private readonly displayNode: OscilloscopeDisplayNode;
  private readonly patchLayer: PatchCableLayer;

  private readonly measuredFrequency = new NumberProperty(0);
  private readonly measuredPeriod = new NumberProperty(0);
  private readonly measuredVpp = new NumberProperty(0);
  private readonly measuredVrms = new Property<number | null>(null);
  private readonly measuredVmax = new NumberProperty(0);
  private readonly measuredVmin = new NumberProperty(0);
  private readonly measuredDutyCycle = new Property<number | null>(null);
  private readonly measuredRiseTime = new NumberProperty(0);
  private readonly measuredFallTime = new NumberProperty(0);
  private readonly measuredMean = new Property<number | null>(null);
  private readonly measuredPhase = new NumberProperty(0);

  private readonly measuredDeltaTime = new NumberProperty(0);
  private readonly measuredCursorFrequency = new NumberProperty(0);
  private readonly measuredDeltaVoltage = new NumberProperty(0);
  private readonly measuredFrequency1 = new NumberProperty(0);
  private readonly measuredFrequency2 = new NumberProperty(0);
  private readonly measuredDeltaFrequency = new NumberProperty(0);

  /** Every measured Property, so Reset All cannot leave one behind. */
  private readonly measuredProperties: (Property<number | null> | NumberProperty)[];

  private redrawDirty = true;
  private readonly markRedrawDirty = (): void => {
    this.redrawDirty = true;
  };
  private readonly renderInputs: TReadOnlyProperty<unknown>[] = [];

  private readonly readout: MeasurementReadoutNode;
  private readonly cursorReadout: CursorReadoutNode;
  private secondsSinceDescribed = 0;

  // Built on first use and reused: a new Dialog per press would accumulate one
  // undisposed dialog (and its localized Texts) for every visit to the Lab menu.
  private labDialog: LabActivitiesDialog | null = null;

  public constructor(model: OscilloscopeModel, providedOptions: OscilloscopeScreenViewOptions) {
    const options = optionize<OscilloscopeScreenViewOptions, OscilloscopeScreenViewSelfOptions, ScreenViewOptions>()(
      {
        layoutBounds: LAYOUT_BOUNDS,
        screenSummaryContent: new OscilloscopeScreenSummaryContent(model),
      },
      providedOptions,
    );
    const { showMeasurementsProperty } = options;

    super(options);

    this.model = model;
    this.measuredProperties = [
      this.measuredFrequency,
      this.measuredPeriod,
      this.measuredVpp,
      this.measuredVrms,
      this.measuredVmax,
      this.measuredVmin,
      this.measuredDutyCycle,
      this.measuredRiseTime,
      this.measuredFallTime,
      this.measuredMean,
      this.measuredPhase,
      this.measuredDeltaTime,
      this.measuredCursorFrequency,
      this.measuredDeltaVoltage,
      this.measuredFrequency1,
      this.measuredFrequency2,
      this.measuredDeltaFrequency,
    ];

    const displayNode = new OscilloscopeDisplayNode(model, {
      left: SCREEN_VIEW_MARGIN,
      top: SCREEN_VIEW_MARGIN,
    });
    this.displayNode = displayNode;
    this.addChild(displayNode);

    const readout = new MeasurementReadoutNode(
      {
        frequencyProperty: this.measuredFrequency,
        periodProperty: this.measuredPeriod,
        vppProperty: this.measuredVpp,
        vrmsProperty: this.measuredVrms,
        vmaxProperty: this.measuredVmax,
        vminProperty: this.measuredVmin,
        dutyCycleProperty: this.measuredDutyCycle,
        riseTimeProperty: this.measuredRiseTime,
        fallTimeProperty: this.measuredFallTime,
        meanProperty: this.measuredMean,
        phaseProperty: this.measuredPhase,
        showPhaseProperty: new DerivedProperty(
          [model.ch1.enabledProperty, model.ch2.enabledProperty],
          (a, b) => a && b,
        ),
      },
      showMeasurementsProperty,
    );
    readout.left = displayNode.left + 8;
    readout.top = displayNode.top + 8;
    this.addChild(readout);
    this.readout = readout;

    const cursorReadout = new CursorReadoutNode(
      {
        deltaTimeProperty: this.measuredDeltaTime,
        cursorFrequencyProperty: this.measuredCursorFrequency,
        deltaVoltageProperty: this.measuredDeltaVoltage,
        frequency1Property: this.measuredFrequency1,
        frequency2Property: this.measuredFrequency2,
        deltaFrequencyProperty: this.measuredDeltaFrequency,
        displayModeProperty: model.displayModeProperty,
      },
      new DerivedProperty(
        [model.cursorsEnabledProperty, model.displayModeProperty],
        (on, mode) => on && (mode === "yt" || mode === "fft"),
      ),
    );
    cursorReadout.right = displayNode.right - 8;
    cursorReadout.top = displayNode.top + 8;
    this.addChild(cursorReadout);
    this.cursorReadout = cursorReadout;

    // Patch cables sit above panels so wires draw over the chassis.
    const patchLayer = new PatchCableLayer({ model, coordinateFrame: this });
    this.patchLayer = patchLayer;

    const responses = StringManager.getInstance().getSimA11yStrings().responses;
    // One Utterance for both, so "acquired" replaces an "armed" that is still queued.
    const singleUtterance = new Utterance();
    model.singleCapturedEmitter.addListener(() => {
      singleUtterance.alert = responses.singleCaptureStringProperty;
      this.addAccessibleContextResponse(singleUtterance);
    });
    const softAcquirePanel = new SoftAcquirePanel(model, {
      showMeasurementsProperty,
      onSingle: () => {
        model.captureSingle();
        singleUtterance.alert = responses.singleArmedStringProperty;
        this.addAccessibleContextResponse(singleUtterance);
      },
      onAutoset: () => this.autoset(),
      onHelp: () => this.showLabs(),
      onExportCsv: () => this.exportCsv(),
      onExportImage: () => this.exportImage(),
    });
    const horizontalPanel = new HorizontalControlPanel(model);
    const triggerPanel = new TriggerControlPanel(model);
    const displayPanel = new DisplayControlPanel(model);
    const verticalPanel = new VerticalControlPanel(model, {
      ch1Bnc: patchLayer.ch1Bnc,
      ch2Bnc: patchLayer.ch2Bnc,
    });
    const generatorPanel = new SignalGeneratorPanel(model, {
      listParent: this,
      sourceJackA: patchLayer.sourceJackA,
      sourceJackB: patchLayer.sourceJackB,
      sourceJackMic: patchLayer.sourceJackMic,
    });

    // TBS geography to the right of the CRT: soft/acquire on top, then a
    // Vertical | Horizontal | Trigger row beneath it.
    const controlsLeft = displayNode.right + 18;
    softAcquirePanel.left = controlsLeft;
    softAcquirePanel.top = SCREEN_VIEW_MARGIN;

    // Vertical | Horizontal | Trigger in one row under the soft/acquire cluster,
    // like the real scope: Vertical on the left, Horizontal and Trigger to its right.
    verticalPanel.left = controlsLeft;
    verticalPanel.top = softAcquirePanel.bottom + 10;

    horizontalPanel.left = verticalPanel.right + 12;
    horizontalPanel.top = softAcquirePanel.bottom + 10;
    triggerPanel.left = horizontalPanel.right + 12;
    triggerPanel.top = softAcquirePanel.bottom + 10;

    // CRT beam controls sit under the Vertical | Horizontal | Trigger row.
    const controlRowBottom = Math.max(verticalPanel.bottom, horizontalPanel.bottom, triggerPanel.bottom);
    displayPanel.left = controlsLeft;
    displayPanel.top = controlRowBottom + 10;

    // Generator under the CRT on the left; wires reach rightward to the BNCs.
    // Capped to the space left above the bottom margin, so longer translations shrink
    // the panel instead of pushing its lower edge under the navigation bar.
    generatorPanel.maxHeight = this.layoutBounds.maxY - SCREEN_VIEW_MARGIN - (displayNode.bottom + 10);
    generatorPanel.left = SCREEN_VIEW_MARGIN;
    generatorPanel.top = displayNode.bottom + 10;

    this.addChild(softAcquirePanel);
    this.addChild(horizontalPanel);
    this.addChild(triggerPanel);
    this.addChild(verticalPanel);
    this.addChild(displayPanel);
    this.addChild(generatorPanel);
    this.addChild(patchLayer);

    // After layout, draw the default CH1←OUT A cable. The layer keeps itself in
    // sync with the patch Properties from here on, so no extra listener is needed.
    patchLayer.redrawWires();

    const resetAllButton = new ResetAllButton({
      ...FLAT_RESET_ALL_BUTTON_OPTIONS,
      listener: () => {
        model.reset();
        this.reset();
        patchLayer.redrawWires();
      },
      right: this.layoutBounds.maxX - SCREEN_VIEW_MARGIN,
      bottom: this.layoutBounds.maxY - SCREEN_VIEW_MARGIN,
    });
    this.addChild(resetAllButton);

    this.addChild(
      new Node({
        pdomOrder: [
          ...softAcquirePanel.controlsInOrder,
          ...horizontalPanel.controlsInOrder,
          ...triggerPanel.controlsInOrder,
          ...verticalPanel.controlsInOrder,
          ...displayPanel.controlsInOrder,
          patchLayer.sourceJackA,
          patchLayer.sourceJackB,
          patchLayer.sourceJackMic,
          generatorPanel.waveformComboBox,
          generatorPanel.frequencySlider,
          generatorPanel.amplitudeSlider,
          generatorPanel.offsetSlider,
          generatorPanel.dutySlider,
          generatorPanel.phaseSlider,
          displayNode.triggerMarker,
          ...displayNode.cursorsInOrder,
          readout,
          cursorReadout,
          resetAllButton,
        ],
      }),
    );

    this.renderInputs.push(
      model.ch1.enabledProperty,
      model.ch1.voltsPerDivisionProperty,
      model.ch1.probeProperty,
      model.ch1.positionProperty,
      model.ch1.couplingProperty,
      model.ch1.invertedProperty,
      model.ch1.inputProperty,
      model.ch2.enabledProperty,
      model.ch2.voltsPerDivisionProperty,
      model.ch2.probeProperty,
      model.ch2.positionProperty,
      model.ch2.couplingProperty,
      model.ch2.invertedProperty,
      model.ch2.inputProperty,
      model.displayModeProperty,
      model.mathModeProperty,
      model.persistenceProperty,
      model.intensityProperty,
      model.focusProperty,
      model.beamFinderProperty,
      model.cursorsEnabledProperty,
      model.cursorTime1Property,
      model.cursorTime2Property,
      model.cursorVolt1Property,
      model.cursorVolt2Property,
      model.trigger.sourceProperty,
      model.trigger.levelProperty,
      model.trigger.holdoffProperty,
      model.timePerDivisionProperty,
      model.horizontalPositionProperty,
      model.magnifyProperty,
      model.delayedSweepModeProperty,
      model.delayProperty,
      model.delayedTimePerDivisionProperty,
    );
    for (const property of this.renderInputs) {
      property.lazyLink(this.markRedrawDirty);
    }

    model.refresh();
    this.redraw();
    this.redrawDirty = false;
    this.describeReadouts();
  }

  private showLabs(): void {
    this.labDialog ??= new LabActivitiesDialog(this.model, () => {
      this.model.refresh();
      this.redraw();
      this.redrawDirty = false;
      this.patchLayer.redrawWires();
    });
    this.labDialog.show();
  }

  private redraw(): void {
    this.displayNode.update();
    this.updateMeasurements();
  }

  private updateMeasurements(): void {
    const model = this.model;
    const capture = model.primaryCapture;
    const { clean } = capture;
    const { cleanWindowSeconds } = model.sweepTiming;

    // A slow microphone sweep keeps every sample's extremes in its envelope, while the
    // measurement record covers only part of the screen.
    const envelope = capture.input === "microphone" ? capture.getEnvelope() : null;
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const v of envelope?.min ?? clean) {
      min = Math.min(min, v);
    }
    for (const v of envelope?.max ?? clean) {
      max = Math.max(max, v);
    }
    this.measuredVmax.value = max;
    this.measuredVmin.value = min;
    this.measuredVpp.value = max - min;

    const cycles = measureCycles(clean);
    this.measuredVrms.value = cycles.rms;
    this.measuredMean.value = cycles.mean;
    this.measuredDutyCycle.value = cycles.dutyCycle;
    this.measuredRiseTime.value = estimateRiseTime(clean, cleanWindowSeconds);
    this.measuredFallTime.value = estimateFallTime(clean, cleanWindowSeconds);

    const hz = this.measureFrequency(capture);
    this.measuredFrequency.value = hz;
    this.measuredPeriod.value = hz > 0 ? 1 / hz : 0;

    this.updatePhaseMeasurement();

    const deltaDivisionsTime = Math.abs(model.cursorTime2Property.value - model.cursorTime1Property.value);
    const deltaTime = deltaDivisionsTime * model.displayedTimePerDivision;
    this.measuredDeltaTime.value = deltaTime;
    this.measuredCursorFrequency.value = deltaTime > 0 ? 1 / deltaTime : 0;
    const deltaDivisionsVolt = Math.abs(model.cursorVolt1Property.value - model.cursorVolt2Property.value);
    this.measuredDeltaVoltage.value = deltaDivisionsVolt * model.primaryChannel.effectiveVoltsPerDivision;

    const fMax = spectrumMaxFrequency(MEASUREMENT_SAMPLE_COUNT, cleanWindowSeconds, SPECTRUM_BINS);
    const f1 = (model.cursorTime1Property.value / HORIZONTAL_DIVISIONS) * fMax;
    const f2 = (model.cursorTime2Property.value / HORIZONTAL_DIVISIONS) * fMax;
    this.measuredFrequency1.value = f1;
    this.measuredFrequency2.value = f2;
    this.measuredDeltaFrequency.value = Math.abs(f2 - f1);
  }

  /**
   * The frequency to report for a capture.
   *
   * The generator setting it was taken with is exact and noise-free, so it is preferred —
   * but only when the channel is actually showing that signal. A grounded channel or a
   * zero-amplitude signal is a flat line and must read as unmeasurable, and the noise
   * waveform has no single frequency to echo, so it is measured like the microphone.
   */
  private measureFrequency(capture: ChannelCapture): number {
    const signal = capture.signal;
    if (signal && signal.repetitionRate > 0) {
      return signal.settings.amplitude > 0 ? signal.repetitionRate : 0;
    }
    return estimateFrequency(capture.clean, this.model.sweepTiming.cleanWindowSeconds);
  }

  /** Phase of CH2 relative to CH1. Negative reads as "—": there is nothing to compare. */
  private updatePhaseMeasurement(): void {
    const model = this.model;
    const a = model.ch1Capture;
    const b = model.ch2Capture;
    const hasPhase = (capture: ChannelCapture): boolean =>
      capture.signal
        ? capture.signal.repetitionRate > 0 && capture.signal.settings.amplitude > 0
        : capture.input === "microphone";
    if (!(model.ch1.enabledProperty.value && model.ch2.enabledProperty.value && hasPhase(a) && hasPhase(b))) {
      this.measuredPhase.value = -1;
      return;
    }

    // Prefer the generator phase when both channels show it alike — exact and noise-free.
    const settingsA = a.signal?.settings;
    const settingsB = b.signal?.settings;
    if (settingsA && settingsB && settingsA.acCoupled === settingsB.acCoupled) {
      const inversion = a.isInverted === b.isInverted ? 0 : 180;
      this.measuredPhase.value = (settingsB.phaseDegrees - settingsA.phaseDegrees + inversion + 360) % 360;
      return;
    }
    this.measuredPhase.value = estimatePhaseDegrees(a.clean, b.clean, model.sweepTiming.cleanWindowSeconds) ?? -1;
  }

  private autoset(): void {
    const model = this.model;
    const fg = model.functionGenerator;

    model.displayModeProperty.value = "yt";
    model.magnifyProperty.value = false;
    model.delayedSweepModeProperty.value = "off";
    model.horizontalPositionProperty.value = 0;

    // Ensure CH1 has a signal to autoset against.
    if (model.ch1.inputProperty.value === "none") {
      model.connectJack(1, "functionGeneratorA");
    }

    model.ch1.enabledProperty.value = true;
    model.ch1.couplingProperty.value = "DC";
    model.ch1.invertedProperty.value = false;
    model.ch1.probeProperty.value = 1;
    model.ch1.positionProperty.value = 0;
    model.trigger.modeProperty.value = "auto"; // so the sweep below cannot be held
    model.refresh();
    this.updateMeasurements();

    const audioPrimary = model.ch1.inputProperty.value === "microphone";
    const { min, max } = fg.voltageExtremes;
    const peak = Math.max(
      0.01,
      audioPrimary ? this.measuredVpp.value / 2 : fg.amplitudeProperty.value + Math.abs(fg.offsetProperty.value),
    );
    model.ch1.voltsPerDivisionProperty.value = nearestStep(SCOPE_VOLTS_PER_DIV_STEPS, peak / 2);

    const f = audioPrimary ? this.measuredFrequency.value : fg.frequencyProperty.value;
    if (f > 0) {
      const targetTimePerDiv = 3 / f / HORIZONTAL_DIVISIONS;
      model.timePerDivisionProperty.value = nearestStep(SCOPE_TIME_PER_DIV_STEPS, targetTimePerDiv);
    }

    // Halfway up the signal, which for a pulse is not its DC offset.
    const triggerLevel = audioPrimary ? 0 : (min + max) / 2;
    model.trigger.sourceProperty.value = "ch1";
    model.trigger.slopeProperty.value = "rising";
    model.trigger.levelProperty.value = Math.max(
      SCOPE_TRIGGER_LEVEL_RANGE.min,
      Math.min(SCOPE_TRIGGER_LEVEL_RANGE.max, triggerLevel),
    );

    model.timer.isPlayingProperty.value = true;
    model.refresh();
    this.redraw();
    this.patchLayer.redrawWires();
    this.addAccessibleContextResponse(
      StringManager.getInstance().getSimA11yStrings().responses.autosetAppliedStringProperty,
    );
  }

  private exportCsv(): void {
    const model = this.model;
    const n = model.sampleCount;
    const dt = n > 1 ? model.sweepTiming.traceWindowSeconds / (n - 1) : 0;

    const columns: { header: string; data: Float32Array }[] = [];
    if (model.ch1.enabledProperty.value) {
      columns.push({ header: "CH1_V", data: model.ch1Trace });
    }
    if (model.ch2.enabledProperty.value) {
      columns.push({ header: "CH2_V", data: model.ch2Trace });
    }
    if (model.mathModeProperty.value !== "off") {
      columns.push({ header: "MATH_V", data: model.mathTrace });
    }

    const lines: string[] = [["time_s", ...columns.map((c) => c.header)].join(",")];
    for (let i = 0; i < n; i++) {
      const cells = columns.map((c) => (c.data[i] ?? 0).toPrecision(6));
      lines.push([(i * dt).toPrecision(6), ...cells].join(","));
    }
    downloadTextFile("oscilloscope-trace.csv", lines.join("\n"));
  }

  private exportImage(): void {
    this.displayNode.toCanvas((canvas) => {
      canvas.toBlob((blob) => {
        if (blob) {
          triggerBlobDownload(blob, "oscilloscope.png");
        }
      });
    });
  }

  public reset(): void {
    // Every measured Property is recomputed from the fresh capture below, so the
    // resets only matter for the brief moment in between — but leaving any of them
    // out would strand a stale reading if that recompute ever short-circuits.
    for (const property of this.measuredProperties) {
      property.reset();
    }
    this.model.refresh();
    this.redraw();
  }

  /** Brings the screen-reader descriptions of the readouts up to date. */
  private describeReadouts(): void {
    this.readout.updateAccessibleParagraph();
    this.cursorReadout.updateAccessibleParagraph();
    this.secondsSinceDescribed = 0;
  }

  public override step(dt: number): void {
    if (this.model.timer.isPlayingProperty.value) {
      this.model.refresh();
      this.redrawDirty = true;
    }
    if (this.redrawDirty) {
      this.redraw();
      this.redrawDirty = false;
    }
    // Often enough to read, without rewriting the text on every frame.
    this.secondsSinceDescribed += dt;
    if (this.secondsSinceDescribed >= ACCESSIBLE_READOUT_INTERVAL) {
      this.describeReadouts();
    }
  }

  // No dispose() override: joist's ScreenView is deliberately not disposable — its
  // setPDOMOrder() throws, so Node.dispose() cannot complete and any override that
  // called super.dispose() would throw instead of tearing anything down. The screen
  // view and the model share the sim's lifetime, so there is nothing here to
  // release; the components below it (panels, patch layer, display node) each own
  // a DisposalBag and are covered by the memory-leak suite.
}
