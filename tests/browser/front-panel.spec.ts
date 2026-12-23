/**
 * front-panel.spec.ts
 *
 * What only a real browser shows: dragging a patch cable, and the names, values and
 * states the front panel gives a screen reader.
 *
 * Usage: npx playwright test tests/browser/front-panel.spec.ts
 */

import { expect, type Locator, type Page, test } from "@playwright/test";
import type { OscilloscopeModel } from "../../src/oscilloscope-screen/model/OscilloscopeModel.js";
import type { PatchCableLayer } from "../../src/oscilloscope-screen/view/PatchCableLayer.js";

type SimulationWindow = {
  phet: {
    joist: {
      sim: { selectedScreenProperty: { value: { model: OscilloscopeModel; view: { patchLayer: PatchCableLayer } } } };
    };
  };
};

const slider = (page: Page, name: string): Locator => page.getByRole("slider", { name, exact: true });
const button = (page: Page, name: string): Locator => page.getByRole("button", { name, exact: true });

/** Screen position of a jack. */
const jackCenter = (page: Page, jack: "sourceJackA" | "sourceJackB" | "ch2Bnc") =>
  page.evaluate((key) => {
    const { view } = (window as unknown as SimulationWindow).phet.joist.sim.selectedScreenProperty.value;
    const { x, y } = view.patchLayer[key].getJackGlobalCenter();
    return { x, y };
  }, jack);

const inputs = (page: Page) =>
  page.evaluate(() => {
    const { model } = (window as unknown as SimulationWindow).phet.joist.sim.selectedScreenProperty.value;
    return [model.ch1.inputProperty.value, model.ch2.inputProperty.value];
  });

test.beforeEach(async ({ page }) => {
  await page.goto("/?ea");
  await expect(slider(page, "Time per division")).toBeAttached({ timeout: 60_000 });
  // The splash screen fades out before the sim takes pointer input.
  await expect(page.locator("#splash-container, #splash")).toHaveCount(0);
});

test("a source jack can be dragged to a BNC, clicked, and used from the keyboard", async ({ page }) => {
  const from = await jackCenter(page, "sourceJackB");
  const to = await jackCenter(page, "ch2Bnc");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => inputs(page)).toEqual(["functionGeneratorA", "functionGeneratorB"]);

  await page.mouse.click(from.x, from.y); // unplugs
  await expect.poll(() => inputs(page)).toEqual(["functionGeneratorA", "none"]);

  await button(page, "Function generator output B").press("Enter");
  await expect.poll(() => inputs(page)).toEqual(["functionGeneratorA", "functionGeneratorB"]);
});

test("controls expose their settings", async ({ page }) => {
  await expect(slider(page, "Channel 1 volts per division")).toHaveAttribute("aria-valuetext", "500 mV/div");
  await expect(slider(page, "Time per division")).toHaveAttribute("aria-valuetext", "1 ms/div");
  await expect(slider(page, "Channel 1 coupling")).toHaveAttribute("aria-valuetext", "DC");
  await expect(slider(page, "Trigger mode")).toHaveAttribute("aria-valuetext", "Auto");
  await expect(slider(page, "Generator frequency")).toHaveAttribute("aria-valuetext", "200 Hz");

  // The level knob and the line on the screen are two sliders over one value.
  const levels = slider(page, "Trigger level");
  await expect(levels).toHaveCount(2);
  await levels.nth(1).press("ArrowUp");
  await expect(levels.nth(0)).toHaveAttribute("aria-valuetext", "0.10 V");
  await expect(levels.nth(1)).toHaveAttribute("aria-valuetext", "0.10 V");

  const channel2 = button(page, "Channel 2 on or off");
  await expect(channel2).toHaveAttribute("aria-pressed", "false");
  await channel2.press("Enter");
  await expect(channel2).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Channel 2 has no cable connected to its BNC.")).toBeAttached();

  await button(page, "Trigger slope: Rising").press("Enter");
  await expect(button(page, "Trigger slope: Falling")).toBeAttached();
  await button(page, "Math channel: Off").press("Enter");
  await expect(button(page, "Math channel: CH1 + CH2")).toBeAttached();
});

test("measurements and lab activities can be read", async ({ page }) => {
  await expect(page.getByText("Measurements: frequency 200 Hz, period 5 ms")).toBeAttached();
  await button(page, "Open lab activities").press("Enter");
  await button(page, "Find the 3rd harmonic").press("Enter");
  await expect(page.getByText("Measurements: frequency 500 Hz")).toBeAttached();
  await expect(page.getByText("Cursors: frequency 1")).toBeAttached();
});
