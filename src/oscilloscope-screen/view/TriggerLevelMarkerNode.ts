/**
 * TriggerLevelMarkerNode.ts
 *
 * The draggable trigger-level line on the CRT, with a tab at its right edge. It is an
 * {@link AccessibleSlider}, so it takes the same keys as the level knob and announces
 * the level in volts. The display node positions it, since that depends on the trigger
 * source's volts/div and position.
 */

import { Property, type TReadOnlyProperty } from "scenerystack/axon";
import type { Vector2 } from "scenerystack/dot";
import { Shape } from "scenerystack/kite";
import { DragListener, Node, type NodeOptions, Path } from "scenerystack/scenery";
import { AccessibleSlider, type AccessibleSliderOptions } from "scenerystack/sun";
import OscilloscopeColors from "../../OscilloscopeColors.js";
import {
  DISPLAY_WIDTH,
  SCOPE_TRIGGER_LEVEL_RANGE,
  TRIGGER_LEVEL_KEYBOARD_STEP,
  TRIGGER_LEVEL_PAGE_KEYBOARD_STEP,
  TRIGGER_LEVEL_SHIFT_KEYBOARD_STEP,
} from "../../OscilloscopeConstants.js";
import type { Trigger } from "../model/Trigger.js";
import { derivedString } from "./controlHelpers.js";
import { formatVoltage } from "./formatUnits.js";

/** Stroke width of the level line, in screen pixels. */
const LINE_WIDTH = 1;
/** Dash pattern (px on, px off) of the level line. */
const LINE_DASH = [6, 4];
/** Depth and half-height (px) of the drag tab at the right edge. */
const TAB_DEPTH = 12;
const TAB_HALF_HEIGHT = 6;

export type TriggerLevelMarkerNodeOptions = {
  accessibleName: TReadOnlyProperty<string>;
  /** Converts a global pointer point to a trigger level in volts. */
  pointerToLevel: (globalPoint: Vector2) => number;
};

const AccessibleSliderNode = AccessibleSlider(Node, 0);

export class TriggerLevelMarkerNode extends AccessibleSliderNode {
  private readonly disposeTriggerLevelMarkerNode: () => void;

  public constructor(trigger: Trigger, options: TriggerLevelMarkerNodeOptions) {
    const enabledRangeProperty = new Property(SCOPE_TRIGGER_LEVEL_RANGE);
    const levelTextProperty = derivedString(trigger.levelProperty, formatVoltage);

    const superOptions: AccessibleSliderOptions & Pick<NodeOptions, "accessibleName" | "cursor"> = {
      valueProperty: trigger.levelProperty,
      enabledRangeProperty,
      keyboardStep: TRIGGER_LEVEL_KEYBOARD_STEP,
      shiftKeyboardStep: TRIGGER_LEVEL_SHIFT_KEYBOARD_STEP,
      pageKeyboardStep: TRIGGER_LEVEL_PAGE_KEYBOARD_STEP,
      pdomCreateAriaValueText: () => levelTextProperty.value,
      pdomDependencies: [levelTextProperty],
      pdomRepeatEqualValueText: false,
      accessibleName: options.accessibleName,
      cursor: "ns-resize",
    };
    super(superOptions);

    const line = new Path(Shape.lineSegment(0, 0, DISPLAY_WIDTH, 0), {
      stroke: OscilloscopeColors.triggerColorProperty,
      lineWidth: LINE_WIDTH,
      lineDash: LINE_DASH,
    });
    const tab = new Path(
      new Shape()
        .moveTo(DISPLAY_WIDTH - TAB_DEPTH, -TAB_HALF_HEIGHT)
        .lineTo(DISPLAY_WIDTH, 0)
        .lineTo(DISPLAY_WIDTH - TAB_DEPTH, TAB_HALF_HEIGHT)
        .close(),
      { fill: OscilloscopeColors.triggerColorProperty },
    );
    this.children = [line, tab];

    // Pointer only: AccessibleSlider owns the keyboard.
    const dragListener = new DragListener({
      drag: (event) => {
        trigger.levelProperty.value = SCOPE_TRIGGER_LEVEL_RANGE.constrainValue(
          options.pointerToLevel(event.pointer.point),
        );
      },
    });
    this.addInputListener(dragListener);

    this.disposeTriggerLevelMarkerNode = () => {
      this.removeInputListener(dragListener);
      dragListener.dispose();
      line.dispose();
      tab.dispose();
      levelTextProperty.dispose();
      enabledRangeProperty.dispose();
    };
  }

  public override dispose(): void {
    // The slider's value-text multilink observes levelTextProperty, so it goes first.
    super.dispose();
    this.disposeTriggerLevelMarkerNode();
  }
}
