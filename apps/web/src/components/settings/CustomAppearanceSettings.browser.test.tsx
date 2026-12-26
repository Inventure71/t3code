import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { fakeTimers, render } from "../../../test/render";
import { desktopCapabilities } from "../../customDesktopFrontend";
import { CustomWorkspace } from "../CustomWorkspace";
import "../../index.css";
import {
  readFormatterAppearance,
  readRipplePointerMode,
  readRippleSettings,
} from "../../customAppearancePreferences";
import { GLOSS_STYLE_KEY, serializedGlossStyle } from "../../glossPreferences";
import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import { getRippleLiveScene, readRippleLiveSettings } from "../../rippleLivePreferences";
import { ART_SCENES, RIPPLE_SCENES } from "../../rippleRotation";
import { CustomAppearanceSettings } from "./CustomAppearanceSettings";
import { requestGlossSpans } from "../../markdown/glossClient";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- Exercises the custom Mac settings in the existing browser fixture.
vi.mock(import("../../markdown/glossClient"), async (original) => ({
  ...(await original()),
  requestGlossSpans: vi.fn(),
  getGlossDetails: async () => ({
    state: "ready" as const,
    palettes: { balanced: { date: "purple" }, detailed: { date: "purple" } },
  }),
}));

function privateMacBuild() {
  const previous = desktopCapabilities.gloss;
  desktopCapabilities.gloss = true;
  return {
    [Symbol.dispose]() {
      desktopCapabilities.gloss = previous;
    },
  };
}

it("opens Ripple without Gloss controls or formatting on a portable desktop", async () => {
  expect(desktopCapabilities.gloss).toBe(false);
  vi.mocked(requestGlossSpans).mockClear();
  await using screen = await render(<CustomAppearanceSettings />, { router: "/#gloss-style" });
  await expect
    .element(screen.getByRole("tab", { name: "Ripple", exact: true }))
    .toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("tab", { name: "Gloss" }).query()).toBeNull();
  expect(requestGlossSpans).not.toHaveBeenCalled();
});

function withDefaultGlossStyle() {
  const key = GLOSS_STYLE_KEY;
  const previous = window.localStorage.getItem(key);
  window.localStorage.removeItem(key);
  return {
    [Symbol.dispose]() {
      if (previous === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, previous);
    },
  };
}

it("saves formatting and pointer preferences independently of the Ripple schedule", async () => {
  using _mac = privateMacBuild();
  await using screen = await render(<CustomAppearanceSettings />);

  const formatter = screen.getByRole("combobox", { name: "Message formatting" });
  await formatter.click();
  await page.getByRole("option", { name: "Off", exact: true }).click();
  expect(readFormatterAppearance()).toBe("colors");
  await screen.getByRole("button", { name: "Save style", exact: true }).click();
  expect(readFormatterAppearance()).toBe("off");
  await formatter.click();
  await page.getByRole("option", { name: "Text colors" }).click();
  await screen.getByRole("button", { name: "Save style", exact: true }).click();
  expect(readFormatterAppearance()).toBe("colors");

  await screen.getByRole("tab", { name: "Ripple", exact: true }).click();
  await expect.element(screen.getByText(/^Next switch at /)).toBeVisible();
  const pointer = screen.getByRole("combobox", { name: "Pointer ripples" });
  await expect.element(pointer).toHaveTextContent("Hover, click & drag");
  const previousRotation = readRippleSettings();
  for (const [label, mode] of [
    ["Off", "off"],
    ["Click & drag", "click-drag"],
    ["Hover, click & drag", "hover-click-drag"],
  ] as const) {
    await pointer.click();
    await page.getByRole("option", { name: label, exact: true }).click();
    expect(readRipplePointerMode()).toBe(mode);
    expect(readRippleSettings()).toEqual(previousRotation);
  }
});
it("switches scenes from the menu and the gallery", async () => {
  using _mac = privateMacBuild();
  await using screen = await render(<CustomAppearanceSettings />, {
    router: "/#ripple-live-scene",
  });
  const scenes = screen.getByRole("combobox", { name: "Scene" });
  await scenes.click();
  const menu = page.getByRole("listbox");
  await expect.element(menu.getByRole("option")).toHaveLength(RIPPLE_SCENES.length);
  await menu.getByRole("option", { name: "Magnetic Dust", exact: true }).click();
  expect(getRippleLiveScene()).toBe("magnetic-dust");
  await scenes.click();
  await menu.getByRole("option", { name: "Bioluminescent Tide", exact: true }).click();
  expect(getRippleLiveScene()).toBe("bioluminescent-tide");
  await scenes.click();
  await menu.getByRole("option", { name: "Lava Lamp", exact: true }).click();
  expect(getRippleLiveScene()).toBe("lava-lamp");
  await scenes.click();
  await menu.getByRole("option", { name: "Breakwater", exact: true }).click();
  expect(getRippleLiveScene()).toBe("breakwater");

  for (const [label, id] of [
    ["Koi Pond", "koi-pond"],
    ["Dunes", "dunes"],
    ["Night Garden", "night-garden"],
    ["Meteor Shower", "meteor-shower"],
    ["Circuit Board", "circuit-board"],
    ["Moon Jellies", "moon-jellies"],
    ["Event Horizon", "event-horizon"],
    ["Snowfall", "snowfall"],
    ["Fireworks", "fireworks"],
    ["Hanging Falls", "hanging-falls"],
    ["Murmuration", "murmuration"],
    ["Tesseract", "tesseract"],
    ["Breakwater", "breakwater"],
  ] as const) {
    const tile = screen.getByRole("button", { name: label, exact: true });
    await tile.click();
    await expect.element(tile).toHaveAttribute("aria-pressed", "true");
    await expect.element(scenes).toHaveTextContent(label);
    expect(getRippleLiveScene()).toBe(id);
  }

  await screen.getByRole("button", { name: "Art", exact: true }).click();
  expect(getRippleLiveScene()).toBe("breakwater");
  await expect
    .element(screen.getByRole("button", { name: "Dunes", exact: true }))
    .not.toBeInTheDocument();
  for (const [label, id] of [
    ["The Scream", "the-scream"],
    ["Composition VIII", "composition-viii"],
    ["Midnight Express", "midnight-express"],
    ["Silk Peaks", "silk-peaks"],
    ["Golden Eclipse", "golden-eclipse"],
  ] as const) {
    await screen.getByRole("button", { name: label, exact: true }).click();
    expect(getRippleLiveScene()).toBe(id);
  }
  await screen.getByRole("button", { name: "The Great Wave", exact: true }).click();
  expect(getRippleLiveScene()).toBe("great-wave");
  await expect.element(screen.getByText("Katsushika Hokusai", { exact: false })).toBeVisible();
  const rotation = screen.getByRole("combobox", { name: "Rotation library" });
  await rotation.click();
  await page.getByRole("option", { name: "Art", exact: true }).click();
  expect(readRippleLiveSettings().library).toBe("art");
  expect(ART_SCENES).toContain(getRippleLiveScene());
  await rotation.click();
  await page.getByRole("option", { name: "All scenes", exact: true }).click();
});
it("keeps the active scene when pausing rotation and rejects duplicate switch times", async () => {
  using _mac = privateMacBuild();
  await using screen = await render(<CustomAppearanceSettings />, {
    router: "/#ripple-live-auto",
  });
  const selected = getRippleLiveScene();
  const openSchedule = screen.getByRole("button", { name: "Edit schedule" });
  const automatic = screen.getByRole("switch", { name: "Auto-switch scenes" });
  await automatic.click();
  expect(readRippleLiveSettings().automatic).toBe(false);
  await expect.element(screen.getByText(/^Next switch at /)).not.toBeInTheDocument();
  await expect.element(openSchedule).not.toBeInTheDocument();
  expect(getRippleLiveScene()).toBe(selected);
  await automatic.click();
  expect(readRippleLiveSettings().automatic).toBe(true);
  await expect.element(screen.getByText(/^Next switch at /)).toBeVisible();

  const typing = screen.getByRole("switch", { name: "Typing ripples" });
  await expect.element(typing).not.toBeChecked();
  await typing.click();
  expect(readRippleLiveSettings().typing).toBe(true);
  await typing.click();
  expect(readRippleLiveSettings().typing).toBe(false);

  const bubbles = screen.getByRole("switch", { name: "Reflect off messages and previews" });
  await bubbles.click();
  expect(readRippleLiveSettings().bubbles).toBe(true);
  await bubbles.click();
  expect(readRippleLiveSettings().bubbles).toBe(false);

  await expect
    .element(page.getByLabelText("Scene switch 1", { exact: true }))
    .not.toBeInTheDocument();
  await openSchedule.click();
  const firstTime = screen.getByLabelText("Scene switch 1", { exact: true });
  const save = screen.getByRole("button", { name: "Save schedule" });
  await expect.element(openSchedule).toHaveAttribute("aria-expanded", "true");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await firstTime.fill("07:00");
  await expect.element(save).toBeDisabled();
  await firstTime.fill("01:30");
  await save.click();
  expect(readRippleSettings().switchMinutes[0]).toBe(90);

  await openSchedule.click();
  await page.getByRole("button", { name: "Reset times" }).click();
  await save.click();
  expect(readRippleSettings()).toMatchObject({
    switchMinutes: [0, 420, 600, 780, 960, 1080, 1200, 1320],
  });
});

it("opens Ripple from a schedule search result and lets you return to Gloss", async () => {
  using _mac = privateMacBuild();
  await using screen = await render(<CustomAppearanceSettings />, {
    router: "/#ripple-switch-times",
  });
  const ripple = screen.getByRole("tab", { name: "Ripple", exact: true });
  const gloss = screen.getByRole("tab", { name: "Gloss", exact: true });
  await expect.element(ripple).toHaveAttribute("aria-selected", "true");
  await expect.element(screen.getByRole("button", { name: "Edit schedule" })).toBeVisible();
  await gloss.click();
  await expect.element(gloss).toHaveAttribute("aria-selected", "true");
});

it("reveals the original only after a deliberate Gloss hold and cancels other shortcuts", async () => {
  using _mac = privateMacBuild();
  await using screen = await render(
    <>
      <CustomWorkspace />
      <CustomAppearanceSettings />
    </>,
  );
  const shortcut = screen.getByRole("combobox", { name: "Hold to hide Gloss" });
  await expect.element(shortcut).toHaveTextContent("⌘⌥⇧");
  const original = () => document.documentElement.hasAttribute("data-gloss-original");
  const chord = { metaKey: true, altKey: true, shiftKey: true };
  const down = (key: string, flags: KeyboardEventInit) =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key, ...flags }));
  {
    using _timers = fakeTimers();
    down("Alt", { altKey: true });
    vi.advanceTimersByTime(400);
    expect(original()).toBe(false);
    down("Shift", chord);
    vi.advanceTimersByTime(299);
    expect(original()).toBe(false);
    down("t", chord);
    vi.advanceTimersByTime(300);
    expect(original()).toBe(false);
    down("Meta", chord);
    vi.advanceTimersByTime(300);
    expect(original()).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt" }));
    expect(original()).toBe(false);
  }
  await shortcut.click();
  await page.getByRole("option", { name: "⌥⇧", exact: true }).click();
  {
    using _timers = fakeTimers();
    down("Shift", chord);
    vi.advanceTimersByTime(300);
    expect(original()).toBe(false);
    down("Alt", { altKey: true, shiftKey: true });
    vi.advanceTimersByTime(300);
    expect(original()).toBe(true);
    window.dispatchEvent(new Event("blur"));
    expect(original()).toBe(false);
  }
  await shortcut.click();
  await page.getByRole("option", { name: "⌘⌥⇧", exact: true }).click();
});

it("edits Gloss in place and shows color groups", async () => {
  using _preferences = withDefaultGlossStyle();
  using _mac = privateMacBuild();
  await using screen = await render(<CustomAppearanceSettings />);
  const customize = screen.getByRole("button", { name: "Customize style" });
  await customize.click();
  await expect.element(customize).toHaveAttribute("aria-expanded", "true");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await screen.getByRole("combobox", { name: "Gloss style" }).click();
  await expect.element(page.getByRole("option", { name: "Layout only" })).not.toBeInTheDocument();
  await page.getByRole("option", { name: "Detailed" }).click();
  const date = screen.getByRole("combobox", { name: "Dates", exact: true });
  await expect.element(date).toHaveTextContent("Purple (preset)");
  expect(date.element().querySelector('[data-gloss-color="purple"]')).not.toBeNull();
  await date.click();
  const menu = page.getByRole("listbox");
  await expect.element(menu.getByText("Preset and off", { exact: true })).toBeVisible();
  await expect.element(menu.getByText("Text colors", { exact: true })).toBeVisible();
  await menu.getByRole("option", { name: "Highlight in Pink", exact: true }).click();
  await screen.getByText("Advanced", { exact: true }).click();
  await screen.getByRole("spinbutton", { name: "Minimum confidence", exact: true }).fill("75");
  const saved = () => JSON.parse(window.localStorage.getItem("t3code:gloss-style") ?? "null");
  expect(saved()).toBeNull();
  await screen.getByRole("tab", { name: "Ripple", exact: true }).click();
  await screen.getByRole("tab", { name: "Gloss", exact: true }).click();
  await expect.element(date).toHaveTextContent("Highlight in Pink");
  expect(saved()).toBeNull();

  const save = screen.getByRole("button", { name: "Save style", exact: true });
  await save.click();
  expect(saved()).toEqual({
    base: "detailed",
    settings: { colors: { date: "highlight-pink" }, confidence: 0.75 },
  });
  await expect.element(customize).toHaveAttribute("aria-expanded", "true");
  await expect.element(date).toHaveTextContent("Highlight in Pink");
  await expect
    .element(screen.getByRole("spinbutton", { name: "Minimum confidence", exact: true }))
    .toHaveValue(75);
  await screen.getByRole("button", { name: "Reset Gloss style", exact: true }).click();
  await save.click();
  expect(saved()).toEqual({ base: "balanced", settings: {} });
});

it("compares the same example under saved and unsaved Gloss styles", async () => {
  using _preferences = withDefaultGlossStyle();
  const format = vi.mocked(requestGlossSpans);
  format.mockClear();
  format.mockImplementation(async (text, style) => {
    const term = text.includes("December 15") ? "December 15" : "October 8";
    const start = text.indexOf(term);
    return {
      text,
      resultId: undefined,
      spans: [
        {
          start,
          end: start + term.length,
          label: "date",
          color: style.settings.colors?.date ?? (style.base === "detailed" ? "blue" : "purple"),
        },
      ],
    };
  });
  using _mac = privateMacBuild();
  await using screen = await render(<CustomAppearanceSettings />);
  await screen.getByRole("button", { name: "Compare", exact: true }).click();
  const before = screen.getByRole("region", { name: "Saved style" });
  const after = screen.getByRole("region", { name: "Draft style" });
  await expect
    .element(before.getByText("December 15", { exact: true }))
    .toHaveAttribute("data-gloss-color", "purple");
  await expect
    .element(after.getByText("December 15", { exact: true }))
    .toHaveAttribute("data-gloss-color", "purple");
  expect(format).toHaveBeenCalledTimes(1);
  const density = screen.getByRole("slider", { name: "Highlight density" });
  density.element().focus();
  await userEvent.keyboard("{Home}");
  await expect.element(after.getByText("December 15", { exact: true })).not.toBeInTheDocument();
  await userEvent.keyboard("{End}");
  await expect
    .element(after.getByText("December 15", { exact: true }))
    .toHaveAttribute("title", "Dates");
  expect(format).toHaveBeenCalledTimes(1);

  await screen.getByRole("combobox", { name: "Gloss style" }).click();
  await page.getByRole("option", { name: "Detailed" }).click();
  await expect
    .element(after.getByText("December 15", { exact: true }))
    .toHaveAttribute("data-gloss-color", "blue");
  await expect
    .element(before.getByText("December 15", { exact: true }))
    .toHaveAttribute("data-gloss-color", "purple");
  await screen.getByRole("combobox", { name: "Dates", exact: true }).click();
  await page.getByRole("option", { name: "Highlight in Pink", exact: true }).click();
  await expect
    .element(after.getByText("December 15", { exact: true }))
    .toHaveAttribute("data-gloss-highlight");

  await screen.getByRole("combobox", { name: "Example length" }).click();
  await page.getByRole("option", { name: "Long", exact: true }).click();
  await expect
    .element(before.getByText("October 8", { exact: true }))
    .toHaveAttribute("data-gloss-color", "purple");
  await expect
    .element(after.getByText("October 8", { exact: true }))
    .toHaveAttribute("data-gloss-color", "pink");
  expect(window.localStorage.getItem("t3code:gloss-style")).toBeNull();

  await screen.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect
    .element(after.getByText("October 8", { exact: true }))
    .toHaveAttribute("data-gloss-color", "purple");
});

it("previews, edits, and saves an experimental preset with its own defaults", async () => {
  using _preferences = withDefaultGlossStyle();
  window.localStorage.setItem(
    GLOSS_STYLE_KEY,
    JSON.stringify({ base: "detailed", settings: { confidence: 0.75, colors: { date: "pink" } } }),
  );
  const format = vi.mocked(requestGlossSpans);
  format.mockClear();
  format.mockImplementation(async (text) => ({ text, resultId: undefined, spans: [] }));
  using _mac = privateMacBuild();
  await using screen = await render(<CustomAppearanceSettings />);
  await screen.getByRole("button", { name: "Compare", exact: true }).click();
  const picker = screen.getByRole("combobox", { name: "Gloss style" });
  await picker.click();
  const menu = page.getByRole("listbox");
  await expect.element(menu.getByText("T3 presets", { exact: true })).toBeVisible();
  await expect.element(menu.getByText("Gloss presets", { exact: true })).toBeVisible();
  await menu.getByRole("option", { name: "exp-sol", exact: true }).click();

  await expect.element(picker).toHaveTextContent("exp-sol");
  await expect
    .element(screen.getByRole("combobox", { name: "Dates", exact: true }))
    .toHaveTextContent("Purple (preset)");
  await screen.getByText("Advanced", { exact: true }).click();
  const minimum = screen.getByRole("spinbutton", { name: "Minimum confidence", exact: true });
  await expect.element(minimum).toHaveValue(null);
  await expect.element(minimum).toHaveAttribute("placeholder", "55% (preset)");
  await vi.waitFor(() =>
    expect(format).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        base: "balanced",
        settings: expect.objectContaining({
          confidence: 0.55,
          keyConfidence: 0.91,
          outcomeFirst: false,
          relevance: 0.48,
          labelConfidence: expect.objectContaining({ subject: 0.98, org_product: 0.72 }),
          colors: expect.objectContaining({
            date: "purple",
            org_product: "teal",
            subject: "teal",
            unsure: "yellow",
          }),
        }),
      }),
    ),
  );
  expect(JSON.parse(serializedGlossStyle()).base).toBe("detailed");

  await minimum.fill("65");
  await screen.getByRole("button", { name: "Save style", exact: true }).click();
  expect(JSON.parse(window.localStorage.getItem(GLOSS_STYLE_KEY) ?? "null")).toEqual({
    base: "exp-sol",
    settings: { confidence: 0.65 },
  });
  expect(JSON.parse(serializedGlossStyle())).toMatchObject({
    base: "balanced",
    settings: {
      confidence: 0.65,
      labelConfidence: { good: 0.52, bad: 0.52, unsure: 0.53 },
      colors: { date: "purple", subject: "teal", unsure: "yellow" },
    },
  });
});

it("resets custom preferences without clearing the stash or changing notifications", async () => {
  const { readCustomFrontendPreferences } = await import("../../customFrontendPreferences");
  const { PROMPT_STASH_STORAGE_KEY, usePromptStashStore } = await import("../../promptStashStore");
  const previousClientSettings = getClientSettings();
  __setClientSettingsForTests({
    ...previousClientSettings,
    notificationMode: "sound",
    inAppNotificationsEnabled: true,
  });
  using _notifications = {
    [Symbol.dispose]: () => __setClientSettingsForTests(previousClientSettings),
  };
  const saved = usePromptStashStore.getState().stashEntry({
    id: "custom-reset-stash",
    createdAt: "2026-03-17T19:12:28.000Z",
    prompt: "Save this for later",
    attachments: [],
    droppedImageNames: [],
  });
  expect(saved.durable).toBe(true);
  using _stash = {
    [Symbol.dispose]: () => {
      usePromptStashStore.getState().takeEntry("custom-reset-stash");
    },
  };

  using _mac = privateMacBuild();
  await using screen = await render(<CustomAppearanceSettings />, {
    router: "/#custom-sidebar-stash",
  });
  const scope = screen.getByRole("combobox", { name: "Prompt stash scope" });
  await expect.element(scope).toHaveTextContent("Project");
  await scope.click();
  await page.getByRole("option", { name: "Thread group" }).click();
  await screen.getByRole("switch", { name: "Keep last visited thread in Smart view" }).click();
  expect(readCustomFrontendPreferences()).toMatchObject({
    stashScope: "group",
    keepLastVisitedInSmartView: false,
  });
  await screen.getByRole("tab", { name: "Ripple", exact: true }).click();
  await screen.getByRole("tab", { name: "Sidebar & Composer", exact: true }).click();
  await expect.element(scope).toHaveTextContent("Thread group");

  const groupPreferencesKey = "t3code:sidebar:group-smart-view";
  localStorage.setItem(
    groupPreferencesKey,
    JSON.stringify({ team: { enabled: false, lastVisited: "device:thread" } }),
  );
  using _groupPreferences = {
    [Symbol.dispose]: () => localStorage.removeItem(groupPreferencesKey),
  };
  await screen.getByRole("button", { name: "Reset custom preferences" }).click();
  const confirm = page.getByRole("alertdialog");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect(readCustomFrontendPreferences().stashScope).toBe("group");
  await screen.getByRole("button", { name: "Reset custom preferences" }).click();
  await confirm.getByRole("button", { name: "Reset", exact: true }).click();
  expect(JSON.parse(localStorage.getItem(groupPreferencesKey) ?? "{}")).toEqual({
    team: { lastVisited: "device:thread" },
  });
  expect(readCustomFrontendPreferences()).toMatchObject({
    stashScope: "project",
    keepLastVisitedInSmartView: true,
  });
  expect(getClientSettings()).toMatchObject({
    notificationMode: "sound",
    inAppNotificationsEnabled: true,
  });
  expect(localStorage.getItem(PROMPT_STASH_STORAGE_KEY)).toContain("Save this for later");
});

it("keeps event frequency and scroll response when events are switched off and back on", async () => {
  using _mac = privateMacBuild();
  await using screen = await render(<CustomAppearanceSettings />, { router: "/#ripple-events" });
  const enabled = screen.getByRole("switch", { name: "Enable events" });
  const frequency = screen.getByRole("combobox", { name: "Event frequency" });
  const response = screen.getByRole("combobox", { name: "Scroll response" });
  await expect.element(enabled).toBeChecked();
  await expect.element(frequency).toHaveTextContent("Normal · 2–8 min");
  await frequency.click();
  await page.getByRole("option", { name: "Demo · 12–22 sec" }).click();
  await enabled.click();
  await expect.element(frequency).toBeDisabled();
  await response.click();
  await page.getByRole("option", { name: "Subtle", exact: true }).click();
  expect(readRippleLiveSettings()).toMatchObject({
    events: false,
    eventFrequency: "demo",
    scrollResponse: "subtle",
  });
  await enabled.click();
  await expect.element(frequency).toBeEnabled();
  await expect.element(frequency).toHaveTextContent("Demo · 12–22 sec");
  expect(readRippleLiveSettings()).toMatchObject({
    events: true,
    eventFrequency: "demo",
    scrollResponse: "subtle",
  });
});
