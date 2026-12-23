/**
 * CursorReadoutNode.ts
 *
 * A translucent readout for the draggable measurement cursors, shown at the
 * top-right of the display when cursors are enabled. In Y-T mode it reports Δt,
 * 1/Δt, and ΔV; in FFT mode it reports the two frequency-cursor readouts and Δf.
 */

import { DerivedProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { StringUtils } from "scenerystack/phetcommon";
import { GridBox, Node, Rectangle, Text } from "scenerystack/scenery";
import { DisposalBag } from "../../common/DisposalBag.js";
import { FONTS } from "../../common/OscilloscopeViewConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import OscilloscopeColors from "../../OscilloscopeColors.js";
import {
  READOUT_COLUMN_SPACING,
  READOUT_CORNER_RADIUS,
  READOUT_INSET,
  READOUT_ROW_SPACING,
  READOUT_X_PADDING,
  READOUT_Y_PADDING,
} from "../../OscilloscopeConstants.js";
import type { DisplayMode } from "../model/OscilloscopeModel.js";
import { derivedString } from "./controlHelpers.js";
import { formatFrequency, formatPeriod, formatVoltage } from "./formatUnits.js";

const READOUT_FONT = FONTS.CAPTION;

export type CursorMeasurements = {
  readonly deltaTimeProperty: TReadOnlyProperty<number>;
  readonly cursorFrequencyProperty: TReadOnlyProperty<number>;
  readonly deltaVoltageProperty: TReadOnlyProperty<number>;
  readonly frequency1Property: TReadOnlyProperty<number>;
  readonly frequency2Property: TReadOnlyProperty<number>;
  readonly deltaFrequencyProperty: TReadOnlyProperty<number>;
  readonly displayModeProperty: TReadOnlyProperty<DisplayMode>;
};

export class CursorReadoutNode extends Rectangle {
  private readonly bag: DisposalBag;
  private readonly describe: () => string;

  public constructor(measurements: CursorMeasurements, visibleProperty: TReadOnlyProperty<boolean>) {
    const bag = new DisposalBag();
    const m = StringManager.getInstance().getMeasurementsStrings();

    const text = (property: TReadOnlyProperty<string>): Text => {
      const node = new Text(property, { font: READOUT_FONT, fill: OscilloscopeColors.cursorColorProperty });
      bag.own(node);
      return node;
    };

    const dtString = derivedString(
      measurements.deltaTimeProperty,
      (s) => (s > 0 ? formatPeriod(s) : m.noneStringProperty.value),
      [m.noneStringProperty],
    );
    const freqString = derivedString(
      measurements.cursorFrequencyProperty,
      (hz) => (hz > 0 ? formatFrequency(hz) : m.noneStringProperty.value),
      [m.noneStringProperty],
    );
    const dvString = derivedString(measurements.deltaVoltageProperty, formatVoltage);
    const f1String = derivedString(
      measurements.frequency1Property,
      (hz) => (hz > 0 ? formatFrequency(hz) : m.noneStringProperty.value),
      [m.noneStringProperty],
    );
    const f2String = derivedString(
      measurements.frequency2Property,
      (hz) => (hz > 0 ? formatFrequency(hz) : m.noneStringProperty.value),
      [m.noneStringProperty],
    );
    const dfString = derivedString(
      measurements.deltaFrequencyProperty,
      (hz) => (hz > 0 ? formatFrequency(hz) : m.noneStringProperty.value),
      [m.noneStringProperty],
    );

    const ytGrid = new GridBox({
      xSpacing: READOUT_COLUMN_SPACING,
      ySpacing: READOUT_ROW_SPACING,
      xAlign: "left",
      rows: [
        [text(m.deltaTimeStringProperty), text(dtString)],
        [text(m.cursorFrequencyStringProperty), text(freqString)],
        [text(m.deltaVoltageStringProperty), text(dvString)],
      ],
    });

    const fftGrid = new GridBox({
      xSpacing: READOUT_COLUMN_SPACING,
      ySpacing: READOUT_ROW_SPACING,
      xAlign: "left",
      rows: [
        [text(m.frequency1StringProperty), text(f1String)],
        [text(m.frequency2StringProperty), text(f2String)],
        [text(m.deltaFrequencyStringProperty), text(dfString)],
      ],
    });

    const ytVisibleProperty = new DerivedProperty([measurements.displayModeProperty], (mode) => mode === "yt");
    const fftVisibleProperty = new DerivedProperty([measurements.displayModeProperty], (mode) => mode === "fft");
    ytGrid.visibleProperty = ytVisibleProperty;
    fftGrid.visibleProperty = fftVisibleProperty;

    const stack = new Node({ children: [ytGrid, fftGrid] });

    super(
      0,
      0,
      Math.max(ytGrid.width, fftGrid.width) + READOUT_X_PADDING,
      Math.max(ytGrid.height, fftGrid.height) + READOUT_Y_PADDING,
      {
        fill: OscilloscopeColors.readoutBackgroundColorProperty,
        cornerRadius: READOUT_CORNER_RADIUS,
        visibleProperty,
      },
    );
    stack.left = READOUT_INSET;
    stack.centerY = this.rectHeight / 2;
    this.addChild(stack);

    this.bag = bag;
    this.bag.own(
      dtString,
      freqString,
      dvString,
      f1String,
      f2String,
      dfString,
      ytVisibleProperty,
      fftVisibleProperty,
      ytGrid,
      fftGrid,
      stack,
    );

    const a11y = StringManager.getInstance().getSimA11yStrings().readouts;
    const spoken = (property: TReadOnlyProperty<string>): string =>
      property.value === m.noneStringProperty.value ? a11y.notAvailableStringProperty.value : property.value;
    this.describe = () =>
      measurements.displayModeProperty.value === "fft"
        ? StringUtils.fillIn(a11y.frequencyCursorsStringProperty.value, {
            frequency1: spoken(f1String),
            frequency2: spoken(f2String),
            deltaFrequency: spoken(dfString),
          })
        : StringUtils.fillIn(a11y.timeCursorsStringProperty.value, {
            deltaTime: spoken(dtString),
            frequency: spoken(freqString),
            deltaVoltage: spoken(dvString),
          });
  }

  /** Rewrites the paragraph a screen reader finds here; nothing is announced. */
  public updateAccessibleParagraph(): void {
    this.accessibleParagraph = this.describe();
  }

  public override dispose(): void {
    this.bag.dispose();
    super.dispose();
  }
}
