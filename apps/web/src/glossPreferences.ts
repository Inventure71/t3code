import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";
import {
  readFormatterAppearance,
  readGlossReading,
  subscribeFormatter,
  subscribeReading,
} from "./customAppearancePreferences";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  useLocalStorage,
} from "./hooks/useLocalStorage";

export const GLOSS_STYLE_KEY = "t3code:gloss-style";
const glossPresets = [
  "balanced",
  "minimal",
  "detailed",
  "entities",
  "grammar",
  "structure",
] as const;
export const glossPickerPresets = glossPresets.filter((preset) => preset !== "structure");
export const glossInks = [
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
  "pink",
] as const;
export const glossColors = [
  "off",
  ...glossInks,
  ...glossInks.map((ink) => `highlight-${ink}` as const),
] as const;
const glossColorLabels = [
  "person",
  "date",
  "place",
  "org_product",
  "term",
  "amount",
  "good",
  "bad",
  "unsure",
  "subject",
  "verb",
  "object",
  "complement",
] as const;
const glossPointLabels = ["symbol", "key", "supporting", "aside", "cancelled"] as const;
export const glossLabels = [...glossColorLabels, ...glossPointLabels] as const;
export const glossFractions = [
  "confidence",
  "relevance",
  "importanceWeight",
  "keyConfidence",
  "colorBudget",
] as const;
export const glossToggles = [
  "boldKey",
  "boldActions",
  "onePerSentence",
  "softGrammar",
  "outcomeFirst",
] as const;
export const glossStyleChoices = {
  supporting: ["never", "sparse", "always"],
  aside: ["off", "italic", "dim", "dimItalic"],
  cancelled: ["off", "strike", "dim", "dimStrike"],
  symbols: ["distinct", ...glossColors],
} as const;

const Fraction = Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 }));
const GlossStyleSettings = Schema.Struct({
  confidence: Schema.optionalKey(Fraction),
  relevance: Schema.optionalKey(Fraction),
  importanceWeight: Schema.optionalKey(Fraction),
  keyConfidence: Schema.optionalKey(Fraction),
  colorBudget: Schema.optionalKey(Fraction),
  boldKey: Schema.optionalKey(Schema.Boolean),
  boldActions: Schema.optionalKey(Schema.Boolean),
  onePerSentence: Schema.optionalKey(Schema.Boolean),
  softGrammar: Schema.optionalKey(Schema.Boolean),
  outcomeFirst: Schema.optionalKey(Schema.Boolean),
  supporting: Schema.optionalKey(Schema.Literals(glossStyleChoices.supporting)),
  aside: Schema.optionalKey(Schema.Literals(glossStyleChoices.aside)),
  cancelled: Schema.optionalKey(Schema.Literals(glossStyleChoices.cancelled)),
  symbols: Schema.optionalKey(Schema.Literals(glossStyleChoices.symbols)),
  colors: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Literals(glossColors)).check(
      Schema.makeFilter((colors) =>
        Object.keys(colors).every((label) =>
          glossColorLabels.some((colorLabel) => colorLabel === label),
        ),
      ),
    ),
  ),
  labelConfidence: Schema.optionalKey(
    Schema.Record(Schema.String, Fraction).check(
      Schema.makeFilter((confidence) =>
        Object.keys(confidence).every((label) =>
          glossLabels.some((knownLabel) => knownLabel === label),
        ),
      ),
    ),
  ),
});

export type GlossRequestStyle = {
  base: (typeof glossPresets)[number];
  settings: typeof GlossStyleSettings.Type;
};

const glossAppPresets = {
  "exp-sol": {
    base: "balanced",
    settings: {
      confidence: 0.55,
      relevance: 0.48,
      importanceWeight: 0.15,
      keyConfidence: 0.91,
      boldKey: true,
      boldActions: false,
      onePerSentence: true,
      softGrammar: false,
      outcomeFirst: false,
      supporting: "never",
      aside: "off",
      cancelled: "off",
      symbols: "off",
      colors: {
        amount: "orange",
        bad: "red",
        complement: "off",
        date: "purple",
        good: "green",
        object: "off",
        org_product: "teal",
        person: "blue",
        place: "teal",
        subject: "teal",
        term: "teal",
        unsure: "yellow",
        verb: "off",
      },
      labelConfidence: {
        good: 0.52,
        bad: 0.52,
        unsure: 0.53,
        date: 0.57,
        amount: 0.6,
        person: 0.69,
        org_product: 0.72,
        place: 0.7,
        term: 0.6,
        subject: 0.98,
      },
    },
  },
} satisfies Record<string, GlossRequestStyle>;

export const glossAppPresetNames = Object.keys(glossAppPresets) as (keyof typeof glossAppPresets)[];

const GlossStyle = Schema.Struct({
  base: Schema.Literals([...glossPresets, ...glossAppPresetNames]),
  settings: GlossStyleSettings,
});
export type GlossStyle = typeof GlossStyle.Type;
export const DEFAULT_GLOSS_STYLE: GlossStyle = { base: "balanced", settings: {} };

function supportedStyle(style: GlossStyle): GlossStyle {
  return style.base === "structure" ? { ...style, base: "balanced" } : style;
}

function isAppGlossPreset(base: string): base is keyof typeof glossAppPresets {
  return Object.hasOwn(glossAppPresets, base);
}

export function getAppGlossPreset(base: GlossStyle["base"]): GlossRequestStyle | undefined {
  return isAppGlossPreset(base) ? glossAppPresets[base] : undefined;
}

export function resolveGlossStyle(style: GlossStyle): GlossRequestStyle {
  if (!isAppGlossPreset(style.base)) {
    return { base: style.base === "structure" ? "balanced" : style.base, settings: style.settings };
  }
  const preset = glossAppPresets[style.base];
  return {
    base: preset.base,
    settings: {
      ...preset.settings,
      ...style.settings,
      colors: { ...preset.settings.colors, ...style.settings.colors },
      labelConfidence: { ...preset.settings.labelConfidence, ...style.settings.labelConfidence },
    },
  };
}

export function serializedGlossStyle(): string {
  return JSON.stringify(
    resolveGlossStyle(readLocalStorageValue(GLOSS_STYLE_KEY, DEFAULT_GLOSS_STYLE, GlossStyle)),
  );
}
export const subscribeGlossStyle = (onChange: () => void) =>
  subscribeLocalStorageKey(GLOSS_STYLE_KEY, onChange);

// All mounted messages share one decoded snapshot, including across virtualized rows.
const subscribers = new Set<() => void>();
let stop: (() => void) | undefined;
let snapshot: ReturnType<typeof readMessageSettings> | undefined;
function readMessageSettings() {
  const replies = readFormatterAppearance();
  const { prompts, density } = readGlossReading();
  return {
    replies,
    prompts: prompts === "inherit" ? replies : prompts,
    density,
    style: serializedGlossStyle(),
  };
}
function messageSettings() {
  return (snapshot ??= readMessageSettings());
}
function subscribeMessages(listener: () => void) {
  subscribers.add(listener);
  if (!stop) {
    const refresh = () => {
      snapshot = readMessageSettings();
      for (const notify of subscribers) notify();
    };
    const off = [
      subscribeFormatter(refresh),
      subscribeReading(refresh),
      subscribeGlossStyle(refresh),
    ];
    stop = () => {
      for (const unsubscribe of off) unsubscribe();
    };
    // A write can land between the first render and React subscribing.
    const next = readMessageSettings();
    if (
      !snapshot ||
      snapshot.replies !== next.replies ||
      snapshot.prompts !== next.prompts ||
      snapshot.density !== next.density ||
      snapshot.style !== next.style
    )
      snapshot = next;
  }
  return () => {
    subscribers.delete(listener);
    if (!subscribers.size) {
      stop?.();
      stop = undefined;
      snapshot = undefined;
    }
  };
}
const noSubscription = () => () => {};
const inactive = () => null;

export function useMessageGloss(active: boolean, prompt: boolean) {
  const settings = useSyncExternalStore(
    active ? subscribeMessages : noSubscription,
    active ? messageSettings : inactive,
    inactive,
  );
  const appearance = (prompt ? settings?.prompts : settings?.replies) ?? "off";
  const density = settings?.density ?? 0;
  const styleKey = appearance !== "off" && density > 0 ? (settings?.style ?? "") : "";
  return { appearance, density, styleKey };
}

export function useGlossStyle() {
  const [style, setStyle] = useLocalStorage(GLOSS_STYLE_KEY, DEFAULT_GLOSS_STYLE, GlossStyle);
  return [supportedStyle(style), setStyle] as const;
}
