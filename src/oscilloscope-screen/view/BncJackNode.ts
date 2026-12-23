/**
 * BncJackNode.ts
 *
 * A circular BNC-style jack used both on the scope vertical section (channel
 * inputs) and on the function-generator / microphone module (source outputs).
 * Click / keyboard activation cycles or disconnects. A jack that starts a cable drag
 * leaves its pointer input to {@link PatchCableLayer}, which tells a click from a drag:
 * two pressing listeners on one node would compete for the pointer.
 */

import { DerivedProperty, type TReadOnlyProperty } from "scenerystack/axon";
import type { Vector2 } from "scenerystack/dot";
import { Circle, FireListener, Node, type NodeOptions, Text, type TPaint, VBox } from "scenerystack/scenery";
import { DisposalBag } from "../../common/DisposalBag.js";
import { FONTS, SPACING } from "../../common/OscilloscopeViewConstants.js";
import OscilloscopeColors from "../../OscilloscopeColors.js";

export type BncJackNodeOptions = {
  /** Caption under the jack. */
  labelStringProperty: TReadOnlyProperty<string>;
  /** Whether a cable is currently plugged in. */
  connectedProperty: TReadOnlyProperty<boolean>;
  /** Accessible name for the jack. */
  accessibleName: TReadOnlyProperty<string> | string;
  /** Optional help text. */
  accessibleHelpText?: TReadOnlyProperty<string> | string;
  /** Fired on click / keyboard activation. */
  onActivate: () => void;
  /** Whether pointer presses are handled by a drag listener added elsewhere. */
  pointerHandledExternally?: boolean;
  /** Outer radius of the jack body. */
  radius?: number;
  /** Accent paint for the inner pin (channel color, etc.). */
  pinFill?: TPaint;
} & Pick<NodeOptions, "cursor">;

export class BncJackNode extends Node {
  private readonly body: Node;
  private readonly bag = new DisposalBag();

  public constructor(options: BncJackNodeOptions) {
    const radius = options.radius ?? 14;
    const pinFill = options.pinFill ?? OscilloscopeColors.textColorProperty;

    const ringFillProperty = new DerivedProperty(
      [
        options.connectedProperty,
        OscilloscopeColors.bncJackConnectedColorProperty,
        OscilloscopeColors.bncJackColorProperty,
      ],
      (connected, connectedColor, freeColor) => (connected ? connectedColor : freeColor),
    );

    const outer = new Circle(radius, {
      fill: ringFillProperty,
      stroke: OscilloscopeColors.panelBorderColorProperty,
      lineWidth: 2,
    });
    const inner = new Circle(radius * 0.45, {
      fill: OscilloscopeColors.displayBackgroundColorProperty,
      stroke: pinFill,
      lineWidth: 2,
    });
    const pin = new Circle(radius * 0.18, { fill: pinFill });

    const body = new Node({ children: [outer, inner, pin] });
    body.mouseArea = body.localBounds.dilated(10);
    body.touchArea = body.localBounds.dilated(14);

    const label = new Text(options.labelStringProperty, {
      font: FONTS.CAPTION_BOLD,
      fill: OscilloscopeColors.textColorProperty,
      maxWidth: radius * 4,
    });

    const helpTextOptions =
      options.accessibleHelpText === undefined ? {} : { accessibleHelpText: options.accessibleHelpText };

    super({
      children: [new VBox({ spacing: SPACING.CONTROL_CAPTION, children: [body, label] })],
      cursor: options.cursor ?? "pointer",
      tagName: "button",
      accessibleName: options.accessibleName,
      ...helpTextOptions,
    });

    this.body = body;

    this.bag.addInputListener(
      this,
      options.pointerHandledExternally
        ? { click: () => options.onActivate() } // keyboard and assistive technology only
        : new FireListener({ fire: () => options.onActivate() }),
    );
    // `ringFillProperty` links the connected-state Property (which the patch layer derives
    // from model state) and two sim-lifetime color Properties; the Texts and Circles
    // hold color/string listeners of their own. None are released by Node.dispose().
    this.bag.own(ringFillProperty, outer, inner, pin, body, label);
  }

  /** Global coordinates of the jack pin (for drawing cables). */
  public getJackGlobalCenter(): Vector2 {
    return this.localToGlobalPoint(this.body.center);
  }

  public override dispose(): void {
    this.bag.dispose();
    super.dispose();
  }
}
