/**
 * LabActivitiesDialog.ts
 *
 * Soft-key "Lab" dialog listing the guided classroom challenges. Choosing one
 * configures the model via {@link LAB_ACTIVITIES} and closes the dialog.
 */

import { Text, VBox } from "scenerystack/scenery";
import { Dialog } from "scenerystack/sim";
import { RectangularPushButton } from "scenerystack/sun";
import { FLAT_RECTANGULAR_BUTTON_OPTIONS } from "../../common/OscilloscopeButtonOptions.js";
import { FONTS, SPACING } from "../../common/OscilloscopeViewConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import OscilloscopeColors from "../../OscilloscopeColors.js";
import type { OscilloscopeModel } from "../model/OscilloscopeModel.js";
import { LAB_ACTIVITIES, type LabActivityId } from "./labActivities.js";

export class LabActivitiesDialog extends Dialog {
  public constructor(model: OscilloscopeModel, onApplied: () => void) {
    const labs = StringManager.getInstance().getLabStrings();

    const titleFor = (id: LabActivityId) => {
      switch (id) {
        case "measureVpp":
          return labs.measureVppTitleStringProperty;
        case "normalTrigger":
          return labs.normalTriggerTitleStringProperty;
        case "thirdHarmonic":
          return labs.thirdHarmonicTitleStringProperty;
        case "lissajous90":
          return labs.lissajous90TitleStringProperty;
      }
    };
    const hintFor = (id: LabActivityId) => {
      switch (id) {
        case "measureVpp":
          return labs.measureVppHintStringProperty;
        case "normalTrigger":
          return labs.normalTriggerHintStringProperty;
        case "thirdHarmonic":
          return labs.thirdHarmonicHintStringProperty;
        case "lissajous90":
          return labs.lissajous90HintStringProperty;
      }
    };

    const buttons = LAB_ACTIVITIES.map((activity) => {
      const label = new VBox({
        align: "left",
        spacing: SPACING.COMPACT,
        children: [
          new Text(titleFor(activity.id), {
            font: FONTS.BODY,
            fill: OscilloscopeColors.controlSurfaceTextColorProperty,
            maxWidth: 420,
          }),
          new Text(hintFor(activity.id), {
            font: FONTS.LABEL,
            fill: OscilloscopeColors.controlSurfaceTextColorProperty,
            maxWidth: 420,
          }),
        ],
      });
      return new RectangularPushButton({
        ...FLAT_RECTANGULAR_BUTTON_OPTIONS,
        content: label,
        accessibleName: titleFor(activity.id),
        accessibleHelpText: hintFor(activity.id),
        listener: () => {
          activity.apply(model);
          onApplied();
          this.hide();
        },
      });
    });

    const content = new VBox({
      align: "left",
      spacing: SPACING.GROUP_ROW,
      children: [
        new Text(labs.introStringProperty, {
          font: FONTS.LABEL,
          // The dialog keeps a white background in both color profiles.
          fill: OscilloscopeColors.controlSurfaceTextColorProperty,
          maxWidth: 460,
        }),
        ...buttons,
      ],
    });

    super(content, {
      title: new Text(labs.titleStringProperty, { font: FONTS.DIALOG_TITLE }),
      closeButtonListener: () => this.hide(),
    });
  }
}
