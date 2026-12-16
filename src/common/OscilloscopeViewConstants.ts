/**
 * OscilloscopeViewConstants.ts
 *
 * Shared fonts, layout spacings, margins, and corner radii for the
 * oscilloscope panels, bench controls, and dialogs. Kept separate from
 * OscilloscopeConstants.ts so model modules never depend on scenery-phet.
 */

import { PhetFont } from "scenerystack/scenery-phet";
import { READOUT_FONT_SIZE } from "../OscilloscopeConstants.js";

/** Text styles shared by front-panel controls, readouts, panels, and dialogs. */
export const FONTS = {
  SILKSCREEN: new PhetFont({ size: 10, weight: "bold" }),
  CAPTION: new PhetFont(READOUT_FONT_SIZE),
  CAPTION_BOLD: new PhetFont({ size: 11, weight: "bold" }),
  STATUS: new PhetFont({ size: 11, style: "italic" }),
  LABEL: new PhetFont(12),
  LABEL_BOLD: new PhetFont({ size: 12, weight: "bold" }),
  CONTROL: new PhetFont(13),
  SECTION_HEADER: new PhetFont({ size: 13, weight: "bold" }),
  BODY: new PhetFont(14),
  GENERATOR_HEADING: new PhetFont({ size: 15, weight: "bold" }),
  DIALOG_TITLE: new PhetFont({ size: 18, weight: "bold" }),
} as const;

/** Gaps between controls and sections, in screen pixels. */
export const SPACING = {
  COMPACT: 2,
  CONTROL_CAPTION: 3,
  BUTTON_ROW: 6,
  SECTION_HEADER: 7,
  PANEL_ROW: 8,
  GROUP_ROW: 10,
  CLUSTER: 12,
  KNOB_ROW: 14,
  CHANNEL_COLUMNS: 16,
  SLIDER_PAIR: 18,
  SOURCE_JACKS: 20,
  CHANNEL_JACKS: 28,
} as const;

/** Insets for buttons and panels, in screen pixels. */
export const MARGINS = {
  BUTTON_X: 8,
  BUTTON_Y: 5,
  COMPACT_PANEL_X: 10,
  COMPACT_PANEL_Y: 8,
  PANEL_X: 12,
  PANEL_Y: 10,
  GENERATOR_PANEL_X: 16,
  GENERATOR_PANEL_Y: 14,
} as const;

/** Corner radii beyond the shared PANEL_CORNER_RADIUS, in screen pixels. */
export const CORNER_RADII = {
  BUTTON: 3,
  GENERATOR_PANEL: 10,
} as const;
