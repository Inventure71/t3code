import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";

const query = vi.hoisted(() => vi.fn());
const customFrontend = vi.hoisted(() => ({ active: false }));
vi.mock(import("./customDesktopFrontend"), () => ({
  get isCustomDesktopFrontend() {
    return customFrontend.active;
  },
}));
vi.mock(
  import("@t3tools/client-runtime/state/runtime"),
  () =>
    ({
      executeAtomQuery: query,
    }) as never,
);
vi.mock(import("./state/primaryEnvironment"), async () => {
  const { Atom } = await import("effect/reactivity");
  return { localEnvironmentIdAtom: Atom.make(EnvironmentId.make("host")) } as never;
});
vi.mock(import("./state/server"), async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    themeServerEnvironmentThemesAtom: Atom.make([
      { id: "nightfall", background: "revision-1" },
      {
        id: "ripple-through-the-grain",
        name: "Ripple Through the Grain",
        appearance: "dark",
        colors: { canvas: "#222222" },
        variants: { light: { canvas: "#eeeeee" } },
        background: "revision-1",
      },
    ]),
  } as never;
});
vi.mock(import("./state/session"), async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    environmentSession: {
      preparedConnectionValueAtom: Atom.family(() =>
        Atom.make({ _tag: "Some", value: { httpBaseUrl: "https://example.com/" } }),
      ),
    },
  } as never;
});
vi.mock(
  import("./state/assets"),
  () =>
    ({
      assetEnvironment: { createUrl: vi.fn() },
    }) as never,
);

import {
  applyThemeBackground,
  isRippleLiveSelected,
  startThemeBackground,
  subscribeToRippleLive,
} from "./themeBackground";
import { appAtomRegistry } from "./rpc/atomRegistry";
import {
  applyThemePalette,
  canonicalThemePreference,
  environmentThemeDefinitionsAtom,
  invalidateCustomThemes,
  parseThemeHalves,
  storePublishedEnvironmentThemes,
} from "./themePalette";

const BACKGROUND = "--theme-background-image";
const image = new Blob(["image"], { type: "image/png" });
const offline = () => Promise.reject(new TypeError("Failed to fetch"));
const loaded = async () => ({ ok: true, blob: async () => image });

function setup(storage: Record<string, string> = {}, useCustomFrontend = false) {
  customFrontend.active = useCustomFrontend;
  vi.useFakeTimers();
  const properties = new Map<string, string>();
  const browser = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => storage[key] ?? null,
      setItem: (key: string, value: string) => {
        storage[key] = value;
      },
    },
  });
  vi.stubGlobal("window", browser);
  invalidateCustomThemes();
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), {
      documentElement: {
        dataset: { themeId: "nightfall" },
        classList: { toggle: () => false },
        style: {
          setProperty: (name: string, value: string) => properties.set(name, value),
          removeProperty: (name: string) => properties.delete(name),
        },
      },
    }),
  );
  query.mockReset();
  query.mockResolvedValue({ _tag: "Success", value: { relativeUrl: "/background.png" } });
  const fetchBackground = vi.fn<() => Promise<unknown>>(offline);
  vi.stubGlobal("fetch", fetchBackground);
  const stop = startThemeBackground();
  return {
    properties,
    fetchBackground,
    stop,
    [Symbol.dispose]() {
      stop();
      applyThemeBackground(undefined);
      vi.unstubAllGlobals();
      invalidateCustomThemes();
      vi.useRealTimers();
      customFrontend.active = false;
    },
  };
}

describe("theme backgrounds", () => {
  it("retries a failed download after 1, 2, 4 and 8 seconds", async () => {
    using t = setup();
    t.fetchBackground
      .mockImplementationOnce(async () => new Response(null, { status: 503 }))
      .mockImplementationOnce(offline)
      .mockImplementationOnce(offline)
      .mockImplementationOnce(offline)
      .mockImplementation(loaded);

    applyThemeBackground("nightfall");
    await vi.advanceTimersByTimeAsync(0);
    for (const [delay, attempts] of [
      [1_000, 1],
      [2_000, 2],
      [4_000, 3],
      [8_000, 4],
    ] as const) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(t.fetchBackground).toHaveBeenCalledTimes(attempts);
      expect(t.properties.has(BACKGROUND)).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(t.fetchBackground).toHaveBeenCalledTimes(5);
    expect(t.properties.get(BACKGROUND)).toMatch(/^url\("blob:/);
  });

  it("uses Ripple Live for saved Ripple preferences and retains the published palette in cache", () => {
    const storage: Record<string, string> = {};
    using _test = setup(storage, true);
    const legacy = "ripple-through-the-grain";
    const live = "ripple-live";
    expect(canonicalThemePreference(legacy)).toBe(live);
    expect(parseThemeHalves(JSON.stringify({ light: legacy, dark: legacy }))).toEqual({
      light: live,
      dark: live,
    });

    const themes = appAtomRegistry.get(environmentThemeDefinitionsAtom);
    expect(themes.map(({ id }) => id)).toEqual([live]);
    expect(themes[0]).toMatchObject({ label: "Ripple Live", appearance: "dark" });

    storePublishedEnvironmentThemes();
    const cache = JSON.parse(storage["t3code:environment-themes:v1"]!);
    expect(cache).toEqual([{ ...themes[0], id: legacy, label: "Ripple Through the Grain" }]);
  });

  it("drops the previous image when switching to Ripple Live and reloads it on return", async () => {
    using t = setup({}, true);
    const selections: boolean[] = [];
    const unsubscribe = subscribeToRippleLive(() => selections.push(isRippleLiveSelected()));
    try {
      t.fetchBackground.mockImplementation(loaded);
      applyThemeBackground("nightfall");
      await vi.advanceTimersByTimeAsync(0);
      expect(t.properties.get(BACKGROUND)).toMatch(/^url\("blob:/);

      applyThemePalette("ripple-through-the-grain", "light");
      await vi.advanceTimersByTimeAsync(0);
      expect(isRippleLiveSelected()).toBe(true);
      expect(t.properties.has(BACKGROUND)).toBe(false);
      expect(t.fetchBackground).toHaveBeenCalledTimes(1);

      applyThemeBackground("nightfall");
      await vi.advanceTimersByTimeAsync(0);
      expect(t.properties.get(BACKGROUND)).toMatch(/^url\("blob:/);
      expect(t.fetchBackground).toHaveBeenCalledTimes(2);
      expect(selections).toEqual([true, false]);
    } finally {
      unsubscribe();
    }
  });
});
