/**
 * View-level behaviour that the model alone cannot pin down: which frequency the
 * automatic readout reports, when the phase row has nothing to say, and that the
 * persistence afterglow actually retains more than the sweep already on screen.
 *
 * The view is constructed against a real model; `step()` drives one frame exactly
 * as joist does. Note that ScreenView is deliberately not disposable (see
 * memory-leak.test.ts), so these models are left to the test runner.
 */

import { BooleanProperty } from "scenerystack/axon";
import { type Node, Path } from "scenerystack/scenery";
import { Tandem } from "scenerystack/tandem";
import { describe, expect, it } from "vitest";
import { OscilloscopeModel } from "../src/oscilloscope-screen/model/OscilloscopeModel.js";
import { OscilloscopeDisplayNode } from "../src/oscilloscope-screen/view/OscilloscopeDisplayNode.js";
import { OscilloscopeScreenView } from "../src/oscilloscope-screen/view/OscilloscopeScreenView.js";

function createView(model: OscilloscopeModel): OscilloscopeScreenView {
  return new OscilloscopeScreenView(model, {
    showMeasurementsProperty: new BooleanProperty(true),
    tandem: Tandem.OPT_OUT,
  });
}

/** The measured value the readout is showing, read back off the view. */
function measured(view: OscilloscopeScreenView, key: string): number {
  const value = (view as unknown as Record<string, { value: number }>)[key];
  if (value === undefined) {
    throw new Error(`test fixture: missing measured readout "${key}"`);
  }
  return value.value;
}

describe("automatic frequency readout", () => {
  it("reports the generator's exact setting for a periodic waveform", () => {
    const model = new OscilloscopeModel();
    model.functionGenerator.waveformProperty.value = "sine";
    model.functionGenerator.frequencyProperty.value = 440;
    const view = createView(model);
    view.step(0.016);
    expect(measured(view, "measuredFrequency")).toBe(440);
    expect(measured(view, "measuredPeriod")).toBeCloseTo(1 / 440, 9);
  });

  it("reads as unmeasurable on a grounded channel", () => {
    // GND flattens the trace, so Vpp already reads 0. Echoing the generator knob
    // for frequency at the same time would be describing a signal that is not
    // on screen.
    const model = new OscilloscopeModel();
    model.functionGenerator.frequencyProperty.value = 440;
    model.ch1.couplingProperty.value = "GND";
    const view = createView(model);
    view.step(0.016);
    expect(measured(view, "measuredFrequency")).toBe(0);
    expect(measured(view, "measuredPeriod")).toBe(0);
    expect(measured(view, "measuredVpp")).toBe(0);
  });

  it("reads as unmeasurable on an unpatched channel", () => {
    const model = new OscilloscopeModel();
    model.disconnectChannel(1);
    const view = createView(model);
    view.step(0.016);
    expect(measured(view, "measuredFrequency")).toBe(0);
  });

  it("measures the trace rather than echoing the knob for the noise waveform", () => {
    // Noise has no single frequency for the generator's setting to stand in for.
    const model = new OscilloscopeModel();
    model.functionGenerator.waveformProperty.value = "noise";
    model.functionGenerator.frequencyProperty.value = 440;
    const view = createView(model);
    view.step(0.016);
    expect(measured(view, "measuredFrequency")).not.toBe(440);
  });
});

describe("phase readout", () => {
  it("is negative — rendered as a dash — when only one channel is on", () => {
    const model = new OscilloscopeModel();
    model.ch2.enabledProperty.value = false;
    const view = createView(model);
    view.step(0.016);
    expect(measured(view, "measuredPhase")).toBeLessThan(0);
  });

  it("reports the generator's exact phase when both channels come from it", () => {
    const model = new OscilloscopeModel();
    model.functionGenerator.phaseProperty.value = 90;
    model.connectJack(2, "functionGeneratorB");
    model.ch2.enabledProperty.value = true;
    const view = createView(model);
    view.step(0.016);
    expect(measured(view, "measuredPhase")).toBeCloseTo(90, 6);
  });
});

describe("measurements of a stopped or changed scope", () => {
  it("a held NORMAL sweep keeps the frequency it was captured at", () => {
    const model = new OscilloscopeModel();
    const view = createView(model);
    model.trigger.modeProperty.value = "normal";
    model.trigger.levelProperty.value = 1.5;
    model.functionGenerator.frequencyProperty.value = 1000;
    view.step(0.016);
    expect(measured(view, "measuredFrequency")).toBeCloseTo(200, 9);
  });

  it("changing time/div after STOP does not change the rise time", () => {
    const model = new OscilloscopeModel();
    const view = createView(model);
    model.timer.isPlayingProperty.value = false;
    view.step(0.016);
    const rise = measured(view, "measuredRiseTime");
    expect(rise).toBeCloseTo(0.001476, 5);
    model.timePerDivisionProperty.value = 0.01;
    view.step(0.016);
    expect(measured(view, "measuredRiseTime")).toBe(rise);
  });

  it("redraws a stopped trace against the new time/div", () => {
    const model = new OscilloscopeModel();
    const display = new OscilloscopeDisplayNode(model);
    const traceBounds = () => (display as unknown as { ch1Path: Path }).ch1Path.shape?.bounds;
    model.refresh();
    display.update();
    expect(traceBounds()?.width).toBeCloseTo(560, 3);
    model.timePerDivisionProperty.value = 0.01; // ten times the time across the screen
    display.update();
    expect(traceBounds()?.width).toBeCloseTo(56, 3);
    expect(traceBounds()?.centerX).toBeCloseTo(280, 3);
    display.dispose();
    model.dispose();
  });

  it("reads a dash for the frequency of a zero-amplitude signal", () => {
    const model = new OscilloscopeModel();
    model.functionGenerator.amplitudeProperty.value = 0;
    const view = createView(model);
    expect(measured(view, "measuredFrequency")).toBe(0);
  });

  it("measures whole cycles, or nothing when none is on screen", () => {
    const model = new OscilloscopeModel();
    const fg = model.functionGenerator;
    fg.waveformProperty.value = "square";
    fg.frequencyProperty.value = 250;
    fg.dutyCycleProperty.value = 0.25;
    const view = createView(model);
    expect(measured(view, "measuredDutyCycle")).toBeCloseTo(0.25, 2);
    expect(measured(view, "measuredMean")).toBeCloseTo(-0.5, 2);
    fg.frequencyProperty.value = 70;
    view.step(0.016);
    expect(measured(view, "measuredDutyCycle")).toBeNull();
  });
});

describe("phase of what is drawn", () => {
  function phaseOf(configure: (model: OscilloscopeModel) => void): number {
    const model = new OscilloscopeModel();
    model.connectJack(2, "functionGeneratorB");
    model.ch2.enabledProperty.value = true;
    configure(model);
    return measured(createView(model), "measuredPhase");
  }

  it("adds 180° for one inverted channel and nothing for two", () => {
    expect(
      phaseOf((model) => {
        model.ch2.invertedProperty.value = true;
      }),
    ).toBe(180);
    expect(
      phaseOf((model) => {
        model.ch1.invertedProperty.value = true;
        model.ch2.invertedProperty.value = true;
      }),
    ).toBe(0);
  });

  it("is a dash when a channel is grounded", () => {
    expect(
      phaseOf((model) => {
        model.ch2.couplingProperty.value = "GND";
      }),
    ).toBeLessThan(0);
  });

  it("includes the lead of AC coupling on one channel", () => {
    const lead = phaseOf((model) => {
      model.functionGenerator.frequencyProperty.value = 100;
      model.timePerDivisionProperty.value = 0.005;
      model.ch2.couplingProperty.value = "AC";
    });
    expect(Math.abs(lead - (Math.atan(1 / (2 * Math.PI)) * 180) / Math.PI)).toBeLessThan(0.5);
  });
});

describe("Autoset", () => {
  it("puts the trigger halfway up a pulse, so NORMAL fires", () => {
    const model = new OscilloscopeModel();
    model.functionGenerator.waveformProperty.value = "pulse";
    model.functionGenerator.offsetProperty.value = 1;
    const view = createView(model);
    (view as unknown as { autoset: () => void }).autoset();
    expect(model.trigger.levelProperty.value).toBeCloseTo(1.5, 9);
    model.trigger.modeProperty.value = "normal";
    model.functionGenerator.frequencyProperty.value = 333;
    model.refresh();
    expect(model.ch1Capture.signal?.repetitionRate).toBe(333);
  });
});

describe("X-Y mode", () => {
  it("moves the figure with both vertical position knobs", () => {
    const model = new OscilloscopeModel();
    model.displayModeProperty.value = "xy";
    model.connectJack(2, "functionGeneratorB");
    model.functionGenerator.phaseProperty.value = 90;
    const display = new OscilloscopeDisplayNode(model);
    const center = () => (display as unknown as { xyPath: Path }).xyPath.shape?.bounds.center;
    model.refresh();
    display.update();
    const before = center();
    model.ch1.positionProperty.value = 1;
    model.ch2.positionProperty.value = -1;
    display.update();
    expect((center()?.x ?? 0) - (before?.x ?? 0)).toBeCloseTo(56, 6);
    expect((center()?.y ?? 0) - (before?.y ?? 0)).toBeCloseTo(56, 6);
    display.dispose();
    model.dispose();
  });
});

describe("persistence afterglow", () => {
  /** Every Path in the subtree that currently has a shape. */
  function shapedPaths(node: Node): Path[] {
    const found: Path[] = [];
    const walk = (n: Node): void => {
      if (n instanceof Path && n.shape !== null) {
        found.push(n);
      }
      for (const child of n.children) {
        walk(child);
      }
    };
    walk(node);
    return found;
  }

  it("retains several distinct past sweeps, not just the live one", () => {
    const model = new OscilloscopeModel();
    model.persistenceProperty.value = true;
    const display = new OscilloscopeDisplayNode(model);

    // Sweep the frequency so each captured trace differs from the last.
    const shapes = new Set<unknown>();
    for (let frame = 0; frame < 6; frame++) {
      model.functionGenerator.frequencyProperty.value = 200 + frame * 40;
      model.refresh();
      display.update();
    }
    for (const path of shapedPaths(display)) {
      shapes.add(path.shape);
    }

    // The live trace plus a chain of ghosts behind it — a single-frame ghost would
    // land exactly under the live trace and show nothing at all.
    expect(shapes.size).toBeGreaterThan(3);
    display.dispose();
    model.dispose();
  });

  it("drops every ghost when persistence is switched off", () => {
    const model = new OscilloscopeModel();
    model.persistenceProperty.value = true;
    const display = new OscilloscopeDisplayNode(model);
    for (let frame = 0; frame < 6; frame++) {
      model.functionGenerator.frequencyProperty.value = 200 + frame * 40;
      model.refresh();
      display.update();
    }
    const withGhosts = shapedPaths(display).length;

    model.persistenceProperty.value = false;
    display.update();
    const withoutGhosts = shapedPaths(display).length;

    expect(withoutGhosts).toBeLessThan(withGhosts);
    display.dispose();
    model.dispose();
  });
});

describe("layout", () => {
  it("keeps every visible top-level node inside the layout bounds", () => {
    // Anything past layoutBounds.maxY lands under the navigation bar.
    const view = createView(new OscilloscopeModel());
    for (const child of view.children) {
      if (child.visible && child.bounds.isFinite()) {
        expect(view.layoutBounds.containsBounds(child.bounds), child.constructor.name).toBe(true);
      }
    }
  });
});
