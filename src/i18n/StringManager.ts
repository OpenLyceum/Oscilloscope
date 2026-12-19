/**
 * StringManager.ts
 *
 * Centralizes all localized string access for the simulation.
 *
 * Strings are loaded from JSON files per locale and wrapped in reactive
 * Property objects by SceneryStack. When the user switches language in the
 * Preferences dialog, all StringProperties update automatically.
 *
 * ── How to add a locale ───────────────────────────────────────────────────────
 * 1. Create src/i18n/strings_XX.json with the same keys as strings_en.json
 * 2. Import it below and add `XX: stringsXX` to the locale map
 * 3. Add "XX" to `availableLocales` in src/init.ts
 *
 * ── How to add a string ───────────────────────────────────────────────────────
 * 1. Add the key + English value to strings_en.json
 * 2. Add the same key + translated value to ALL other locale files
 *    (TypeScript will show an error here if any locale is missing a key)
 * 3. Expose the new StringProperty via a new getter method below
 *
 * ── JSON and getter layout (fleet standard, see Baton CONVENTIONS.md §4) ──────
 * Top-level keys, in order: "title", "screens", domain groups, "a11y", "preferences".
 * Accessibility text is nested per screen: "a11y.<screenKey>" matches "screens.<screenKey>";
 * text shared by several screens goes in "a11y.common".
 * Getters: getTitleStringProperty, getScreenNames, getA11yStrings (whole a11y tree),
 * get<Screen>A11yStrings (one screen), getPreferences, and get<Group>Strings for every
 * other top-level group. Fill {{placeholders}} with PatternStringProperty or
 * StringUtils.fillIn, never String.replace.
 */

import type { ReadOnlyProperty } from "scenerystack/axon";
import { LocalizedString } from "scenerystack/chipper";
import stringsEn from "./strings_en.json";
import stringsEs from "./strings_es.json";
import stringsFr from "./strings_fr.json";

// ── Compile-time key-parity check ─────────────────────────────────────────────
// English is the canonical shape; every other locale must match it exactly.
// TypeScript errors here if any locale file is missing (or adds) a key relative to
// English. Add one `satisfies` line per new locale so the check stays exhaustive.
// biome-ignore lint/complexity/noVoid: intentional compile-time type assertion
void (stringsFr satisfies typeof stringsEn);
// biome-ignore lint/complexity/noVoid: intentional compile-time type assertion
void (stringsEn satisfies typeof stringsFr);
// biome-ignore lint/complexity/noVoid: intentional compile-time type assertion
void (stringsEs satisfies typeof stringsEn);
// biome-ignore lint/complexity/noVoid: intentional compile-time type assertion
void (stringsEn satisfies typeof stringsEs);

// ── Build the reactive string property tree ───────────────────────────────────
const stringProperties = LocalizedString.getNestedStringProperties({
  en: stringsEn,
  fr: stringsFr,
  es: stringsEs,
});

/**
 * StringManager is a singleton that provides typed access to all localized
 * strings. Use `StringManager.getInstance()` everywhere — never construct it
 * directly.
 */
export class StringManager {
  private static instance: StringManager | null = null;

  private constructor() {
    // Private — obtain via getInstance()
  }

  public static getInstance(): StringManager {
    if (StringManager.instance === null) {
      StringManager.instance = new StringManager();
    }
    return StringManager.instance;
  }

  /**
   * The simulation title shown in the navigation bar and browser tab.
   * Updates automatically when the locale changes.
   */
  public getTitleStringProperty(): ReadOnlyProperty<string> {
    return stringProperties.titleStringProperty;
  }

  /**
   * Screen name StringProperties used when constructing Screen instances.
   * Each property updates automatically when the locale changes.
   */
  public getScreenNames(): {
    readonly simStringProperty: ReadOnlyProperty<string>;
  } {
    return {
      simStringProperty: stringProperties.screens.simStringProperty,
    };
  }

  /** Function-generator control labels and waveform names. */
  public getGeneratorStrings() {
    return stringProperties.generator;
  }

  /** Signal-source selector labels and microphone status messages. */
  public getSourceStrings() {
    return stringProperties.source;
  }

  /** BNC / patch-cable jack labels. */
  public getPatchStrings() {
    return stringProperties.patch;
  }

  /** Per-channel vertical control labels (volts/div, position, coupling, …). */
  public getVerticalStrings() {
    return stringProperties.vertical;
  }

  /** Horizontal timebase control labels (time/div, position, ×10, X-Y). */
  public getHorizontalStrings() {
    return stringProperties.horizontal;
  }

  /** Trigger control labels (source, level, slope, mode). */
  public getTriggerStrings() {
    return stringProperties.trigger;
  }

  /** CRT display control labels (intensity, focus, beam find). */
  public getDisplayStrings() {
    return stringProperties.display;
  }

  /** Acquisition / display control labels (run/stop, single, autoset, math, …). */
  public getAcquisitionStrings() {
    return stringProperties.acquisition;
  }

  /** On-screen measurement-readout labels. */
  public getMeasurementsStrings() {
    return stringProperties.measurements;
  }

  /** Unit patterns (`{{value}} Hz`, …) and the locale's decimal separator. */
  public getUnitStrings() {
    return stringProperties.units;
  }

  /** Guided lab-activity dialog strings. */
  public getLabStrings() {
    return stringProperties.labs;
  }

  /**
   * Accessibility (Interactive Description) StringProperties.
   *
   * Returns the whole reactive `a11y` string tree, one group per screen. The `a11y.sim`
   * group (see {@link getSimA11yStrings}) is used by the parallel DOM:
   *   - `screenSummary.*` — play-area / control-area overview and an interaction
   *     hint, read by `OscilloscopeScreenSummaryContent`.
   *   - `currentDetails.*` — the pattern strings `OscilloscopeScreenSummaryContent`
   *     composes into a live, model-derived paragraph of the scope's current state.
   *   - `controls.*` — per-control `accessibleName` strings applied to every knob,
   *     switch, and panel button, read through this same nested tree.
   */
  public getA11yStrings() {
    return stringProperties.a11y;
  }

  /**
   * The Sim screen's `a11y.sim` group (screen summary, current details, control
   * names and responses), read by the screen's views.
   */
  public getSimA11yStrings() {
    return stringProperties.a11y.sim;
  }

  /**
   * Simulation-specific preference labels shown in Preferences → Simulation.
   */
  public getPreferences() {
    return stringProperties.preferences;
  }
}
