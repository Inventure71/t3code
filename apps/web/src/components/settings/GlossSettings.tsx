import { labels } from "../../markdown/glossLabels";
import { ChevronDownIcon, SlidersHorizontalIcon } from "lucide-react";
import { GLOSS_SHORTCUTS, useCustomFrontendPreferences } from "../../customFrontendPreferences";
import { Switch } from "../ui/switch";
import { useEffect, useRef, useState } from "react";
import { msg, T, useGT, useMessages } from "gt-react";

import {
  useFormatterSettings,
  useGlossReading,
  DEFAULT_GLOSS_READING,
} from "../../customAppearancePreferences";
import {
  DEFAULT_GLOSS_STYLE,
  getAppGlossPreset,
  glossAppPresetNames,
  glossColors,
  glossFractions,
  glossLabels,
  glossPickerPresets,
  glossStyleChoices,
  glossToggles,
  useGlossStyle,
  type GlossStyle,
} from "../../glossPreferences";
import { getGlossDetails, type GlossPalettes } from "../../markdown/glossClient";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Input } from "../ui/input";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { GlossExamples, type GlossSelection } from "./GlossExamples";
import {
  SettingsRow,
  SettingsSearchTarget,
  SettingsSection,
  useSettingsSearchTargetId,
} from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const presetLabels = {
  balanced: msg("Balanced"),
  minimal: msg("Minimal"),
  detailed: msg("Detailed"),
  entities: msg("Names and numbers"),
  grammar: msg("Sentence parts"),
};
const inkLabels = {
  off: msg("Off"),
  red: msg("Red"),
  orange: msg("Orange"),
  yellow: msg("Yellow"),
  green: msg("Green"),
  teal: msg("Teal"),
  blue: msg("Blue"),
  purple: msg("Purple"),
  pink: msg("Pink"),
};
const advancedLabels = {
  confidence: msg("Minimum confidence"),
  relevance: msg("Minimum relevance"),
  importanceWeight: msg("Weight of sentence importance"),
  keyConfidence: msg("Minimum confidence for key points"),
  colorBudget: msg("Color threshold for supporting points"),
  boldKey: msg("Bold key points"),
  boldActions: msg("Bold task actions"),
  onePerSentence: msg("At most one bold span per sentence"),
  softGrammar: msg("Soften sentence-part colors"),
  outcomeFirst: msg("Prefer outcome colors on overlaps"),
};
const choiceLabels = {
  distinct: msg("Different colors"),
  never: msg("Never"),
  sparse: msg("When little text is colored"),
  always: msg("Always"),
  off: msg("Off"),
  italic: msg("Italic"),
  strike: msg("Strikethrough"),
  dim: msg("Dim"),
  dimItalic: msg("Dim and italic"),
  dimStrike: msg("Dim and strikethrough"),
};

const colorGroups = [
  {
    title: msg("People and facts"),
    labels: ["person", "date", "place", "org_product", "term", "amount", "symbol"],
  },
  { title: msg("Outcomes"), labels: ["good", "bad", "unsure"] },
  { title: msg("Sentence parts"), labels: ["subject", "verb", "object", "complement"] },
] as const;

type Option<V extends string> = {
  value: V;
  label: string;
  color?: string;
  group?: string;
  menuLabel?: string;
};
const colorMenuGroups = [
  { key: "defaults", label: msg("Preset and off") },
  { key: "text", label: msg("Text colors") },
  { key: "highlight", label: msg("Highlights") },
] as const;

function GlossColorSwatch({ color }: { color?: string | undefined }) {
  if (color === undefined) return null;
  const highlight = color.startsWith("highlight-");
  const ink = highlight ? color.slice("highlight-".length) : color;
  return (
    <span
      aria-hidden="true"
      className="gloss-color-swatch size-3 shrink-0 rounded-full border"
      data-gloss-color={ink}
      data-gloss-swatch-highlight={highlight || undefined}
    />
  );
}

function GlossChoiceLabel({ option }: { option?: Option<string> | undefined }) {
  return option ? (
    <span className="inline-flex items-center gap-2">
      <GlossColorSwatch color={option.color} />
      {option.label}
    </span>
  ) : null;
}
function GlossSelect<V extends string>({
  label,
  value,
  options,
  groups,
  onChange,
}: {
  label: string;
  value: V;
  options: readonly Option<V>[];
  groups?: readonly { key: string; label: string }[];
  onChange: (value: V) => void;
}) {
  const items = (items: readonly Option<V>[]) =>
    items.map((option) => (
      <SelectItem key={option.value} value={option.value} aria-label={option.label}>
        <GlossChoiceLabel
          option={option.menuLabel === undefined ? option : { ...option, label: option.menuLabel }}
        />
      </SelectItem>
    ));
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const option = options.find((item) => item.value === next);
        if (option) onChange(option.value);
      }}
    >
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue>
          <GlossChoiceLabel option={options.find((option) => option.value === value)} />
        </SelectValue>
      </SelectTrigger>
      <SelectPopup align="end" alignItemWithTrigger={false}>
        {groups
          ? groups.map(({ key, label }, index) => (
              <SelectGroup key={key}>
                {index > 0 ? <SelectSeparator /> : null}
                <SelectGroupLabel>{label}</SelectGroupLabel>
                {items(options.filter((option) => option.group === key))}
              </SelectGroup>
            ))
          : items(options)}
      </SelectPopup>
    </Select>
  );
}

function FractionInput({
  label,
  value,
  presetValue,
  onChange,
}: {
  label: string;
  value: number | undefined;
  presetValue?: number | undefined;
  onChange: (value: number | undefined) => void;
}) {
  const gt = useGT();
  const presetPercent = presetValue === undefined ? undefined : Math.round(presetValue * 100);
  return (
    <Input
      aria-label={label}
      className="w-24"
      type="number"
      min={0}
      max={100}
      step={1}
      size="sm"
      placeholder={
        presetPercent === undefined ? gt`Preset` : gt`${{ percent: presetPercent }}% (preset)`
      }
      defaultValue={value === undefined ? "" : Math.round(value * 100)}
      onChange={(event) => {
        const raw = event.currentTarget.value;
        const percent = event.currentTarget.valueAsNumber;
        if (!event.currentTarget.validity.badInput && raw === "") onChange(undefined);
        else if (Number.isInteger(percent) && percent >= 0 && percent <= 100)
          onChange(percent / 100);
      }}
    />
  );
}

function GlossStyleControls({
  draft,
  setDraft,
  formKey,
  palettes,
}: {
  draft: GlossStyle;
  setDraft: (update: (style: GlossStyle) => GlossStyle) => void;
  formKey: string;
  palettes: GlossPalettes;
}) {
  const gt = useGT();
  const m = useMessages();
  const target = useSettingsSearchTargetId();
  const [advanced, setAdvanced] = useState(target === "gloss-advanced");
  const [previousTarget, setPreviousTarget] = useState(target);
  if (target !== previousTarget) {
    setPreviousTarget(target);
    if (target === "gloss-advanced") setAdvanced(true);
  }
  const appPreset = getAppGlossPreset(draft.base);
  const presetSettings = appPreset?.settings;
  const palette = palettes[appPreset?.base ?? draft.base];
  const inherited = { value: "", label: gt`Use preset` } as const;
  const colorGroupsForMenu = colorMenuGroups.map(({ key, label }) => ({ key, label: m(label) }));
  function inheritedOption(value: string | undefined) {
    return value === undefined
      ? inherited
      : { value: "" as const, label: gt`${{ value }} (preset)` };
  }
  const colors = glossColors.map((value) => {
    if (value.startsWith("highlight-")) {
      const color = value.slice("highlight-".length) as Exclude<keyof typeof inkLabels, "off">;
      const name = m(inkLabels[color]);
      return {
        value,
        label: gt`Highlight in ${{ name }}`,
        menuLabel: name,
        color: value,
        group: "highlight" as const,
      };
    }
    return {
      value,
      label: m(inkLabels[value as keyof typeof inkLabels]),
      color: value,
      group: value === "off" ? ("defaults" as const) : ("text" as const),
    };
  });

  function changeSetting<K extends keyof GlossStyle["settings"]>(
    name: K,
    value: GlossStyle["settings"][K],
  ) {
    setDraft((current) => {
      const settings = { ...current.settings };
      if (value === undefined) delete settings[name];
      else settings[name] = value;
      return { ...current, settings };
    });
  }

  return (
    <div className="border-t border-border/60">
      <SettingsSearchTarget id="gloss-colors" className="space-y-5 p-4">
        {colorGroups.map((group) => (
          <fieldset key={group.title} className="min-w-0">
            <legend className="mb-2.5 text-sm font-medium">{m(group.title)}</legend>
            <div className="grid gap-x-4 gap-y-3 @md:grid-cols-2 @2xl:grid-cols-3">
              {group.labels.map((label) => {
                const symbol = label === "symbol";
                const base =
                  (symbol ? presetSettings?.symbols : presetSettings?.colors?.[label]) ??
                  palette?.[label];
                const current = symbol ? draft.settings.symbols : draft.settings.colors?.[label];
                const distinct = {
                  value: "distinct" as const,
                  label: m(choiceLabels.distinct),
                  group: "defaults" as const,
                };
                const baseOption = [...colors, distinct].find((item) => item.value === base);
                const inheritedColor = baseOption
                  ? {
                      value: "" as const,
                      label: gt`${{ color: baseOption.label }} (preset)`,
                      color: baseOption.value,
                      group: "defaults" as const,
                    }
                  : { ...inherited, group: "defaults" as const };
                return (
                  <div key={label} className="flex min-w-0 flex-col justify-end gap-1">
                    <span className="text-xs text-muted-foreground">{m(labels[label])}</span>
                    {symbol ? (
                      <GlossSelect
                        label={m(labels[label])}
                        value={current ?? ""}
                        groups={colorGroupsForMenu}
                        options={[inheritedColor, distinct, ...colors]}
                        onChange={(value) => changeSetting("symbols", value || undefined)}
                      />
                    ) : (
                      <GlossSelect
                        label={m(labels[label])}
                        value={draft.settings.colors?.[label] ?? ""}
                        groups={colorGroupsForMenu}
                        options={[inheritedColor, ...colors]}
                        onChange={(value) => {
                          const next = { ...draft.settings.colors };
                          if (value === "") delete next[label];
                          else next[label] = value;
                          changeSetting("colors", Object.keys(next).length > 0 ? next : undefined);
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </fieldset>
        ))}
      </SettingsSearchTarget>
      <SettingsSearchTarget id="gloss-advanced">
        <details
          open={advanced}
          onToggle={(event) => setAdvanced(event.currentTarget.open)}
          className="border-t border-border/60 py-2"
        >
          <summary className="cursor-pointer rounded-md px-3 py-2 text-sm font-medium hover:bg-accent/50">
            <T>Advanced</T>
          </summary>
          <p className="px-3 py-2 text-xs text-muted-foreground">
            <T>Enter a percentage from 0 to 100. Leave a field empty to use the preset.</T>
          </p>
          {glossFractions.map((key) => (
            <SettingsRow
              key={key}
              title={m(advancedLabels[key])}
              devicePreference
              control={
                <FractionInput
                  key={formKey}
                  label={m(advancedLabels[key])}
                  value={draft.settings[key]}
                  presetValue={presetSettings?.[key]}
                  onChange={(value) => changeSetting(key, value)}
                />
              }
            />
          ))}
          {glossToggles.map((key) => (
            <SettingsRow
              key={key}
              title={m(advancedLabels[key])}
              devicePreference
              control={
                <GlossSelect
                  label={m(advancedLabels[key])}
                  value={
                    draft.settings[key] === undefined ? "" : draft.settings[key] ? "on" : "off"
                  }
                  options={[
                    inheritedOption(
                      presetSettings?.[key] === undefined
                        ? undefined
                        : presetSettings[key]
                          ? gt`On`
                          : gt`Off`,
                    ),
                    { value: "on", label: gt`On` },
                    { value: "off", label: gt`Off` },
                  ]}
                  onChange={(value) =>
                    changeSetting(key, value === "" ? undefined : value === "on")
                  }
                />
              }
            />
          ))}
          {(["supporting", "aside", "cancelled"] as const).map((key) => (
            <SettingsRow
              key={key}
              title={m(labels[key])}
              devicePreference
              control={
                <GlossSelect
                  label={m(labels[key])}
                  value={draft.settings[key] ?? ""}
                  options={[
                    inheritedOption(
                      presetSettings?.[key] === undefined
                        ? undefined
                        : m(choiceLabels[presetSettings[key]]),
                    ),
                    ...glossStyleChoices[key].map((value) => ({
                      value,
                      label: m(choiceLabels[value]),
                    })),
                  ]}
                  onChange={(value) => changeSetting(key, value || undefined)}
                />
              }
            />
          ))}
          <details className="py-2">
            <summary className="cursor-pointer rounded-md px-3 py-2 text-sm font-medium hover:bg-accent/50">
              <T>Confidence by label</T>
            </summary>
            {glossLabels.map((label) => (
              <SettingsRow
                key={label}
                title={m(labels[label])}
                devicePreference
                control={
                  <FractionInput
                    key={formKey}
                    label={m(labels[label])}
                    value={draft.settings.labelConfidence?.[label]}
                    presetValue={presetSettings?.labelConfidence?.[label]}
                    onChange={(value) => {
                      const next = { ...draft.settings.labelConfidence };
                      if (value === undefined) delete next[label];
                      else next[label] = value;
                      changeSetting(
                        "labelConfidence",
                        Object.keys(next).length > 0 ? next : undefined,
                      );
                    }}
                  />
                }
              />
            ))}
          </details>
        </details>
      </SettingsSearchTarget>
    </div>
  );
}

export function GlossSettings({ active }: { active: boolean }) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const m = useMessages();
  const [reading, setReading] = useGlossReading();
  const [appearance, setAppearance] = useFormatterSettings();
  const [style, setStyle] = useGlossStyle();
  const [preferences, updatePreferences] = useCustomFrontendPreferences();
  const [details, setDetails] = useState<Awaited<ReturnType<typeof getGlossDetails>> | null>(null);
  const customizeTrigger = useRef<HTMLButtonElement>(null);
  const target = useSettingsSearchTargetId();
  const [customizing, setCustomizing] = useState(false);
  if (!customizing && (target === "gloss-colors" || target === "gloss-advanced")) {
    setCustomizing(true);
  }
  const [reset, setReset] = useState(0);
  const [edits, setEdits] = useState<{ baseline: string; selection: GlossSelection } | null>(null);
  const status = details?.state;
  const saved = { appearance, style, reading };
  const baseline = JSON.stringify(saved);
  const draft = edits?.baseline === baseline ? edits.selection : saved;
  const changed = JSON.stringify(draft) !== baseline;
  const preset = draft.style.base === "structure" ? "balanced" : draft.style.base;

  function updateDraft(update: (selection: GlossSelection) => GlossSelection) {
    setEdits((current) => ({
      baseline,
      selection: update(current?.baseline === baseline ? current.selection : saved),
    }));
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Refresh service health when the Gloss tab opens or the desktop window regains focus.
  useEffect(() => {
    if (!active) return;
    let latest: ReturnType<typeof getGlossDetails> | undefined;
    function refresh() {
      const request = getGlossDetails();
      latest = request;
      void request.then((next) => {
        if (request === latest) setDetails(next);
      });
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      latest = undefined;
      window.removeEventListener("focus", refresh);
    };
  }, [active]);
  return (
    <SettingsSection id="gloss" title={gt`Gloss`} hideTitle>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.reading !== reading) setReading(draft.reading);
          if (draft.appearance !== appearance) setAppearance(draft.appearance);
          if (JSON.stringify(draft.style) !== JSON.stringify(style)) setStyle(draft.style);
          setEdits(null);
          if (!customizing) customizeTrigger.current?.focus();
        }}
      >
        <div className="grid gap-4 p-4 @md:grid-cols-2">
          <SettingsSearchTarget
            id="custom-formatter"
            className="flex min-w-0 flex-col justify-end gap-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <h3 className="text-sm font-medium">{gt`Agent replies`}</h3>
              {status ? (
                <span
                  role="status"
                  className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
                >
                  <span
                    aria-hidden="true"
                    className={
                      status === "ready"
                        ? "size-1.5 rounded-full bg-success"
                        : "size-1.5 rounded-full bg-warning"
                    }
                  />
                  {status === "ready"
                    ? gt`Connected`
                    : status === "loading"
                      ? gt`Starting Gloss…`
                      : gt`Gloss is unavailable`}
                </span>
              ) : null}
            </div>
            <GlossSelect
              label={gt`Message formatting`}
              value={draft.appearance}
              options={[
                { value: "colors", label: gt`Text colors` },
                { value: "highlights", label: gt`Highlights` },
                { value: "off", label: gt`Off` },
              ]}
              onChange={(next) => updateDraft((current) => ({ ...current, appearance: next }))}
            />
          </SettingsSearchTarget>
          <SettingsSearchTarget
            {...searchableSetting("gloss-style")}
            className="flex min-w-0 flex-col justify-end gap-2"
          >
            <h3 className="text-sm font-medium">{gt`Gloss style`}</h3>
            <GlossSelect
              label={gt`Gloss style`}
              value={preset}
              groups={[
                { key: "t3", label: gt`T3 presets` },
                { key: "gloss", label: gt`Gloss presets` },
              ]}
              options={[
                ...glossAppPresetNames.map((value) => ({ value, label: value, group: "t3" })),
                ...glossPickerPresets.map((value) => ({
                  value,
                  label: m(presetLabels[value]),
                  group: "gloss",
                })),
              ]}
              onChange={(base) =>
                updateDraft((current) => ({
                  ...current,
                  style: current.style.base === base ? current.style : { base, settings: {} },
                }))
              }
            />
          </SettingsSearchTarget>
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{gt`Your prompts`}</h3>
            <GlossSelect
              label={gt`Your prompts`}
              value={draft.reading.prompts}
              options={[
                { value: "inherit", label: gt`Same as replies` },
                { value: "colors", label: gt`Text colors` },
                { value: "highlights", label: gt`Highlights` },
                { value: "off", label: gt`Off` },
              ]}
              onChange={(prompts) =>
                updateDraft((current) => ({ ...current, reading: { ...current.reading, prompts } }))
              }
            />
          </div>
          <label className="flex flex-col gap-2 text-sm font-medium">
            <span className="flex justify-between">
              {gt`Highlight density`}
              <span className="text-xs tabular-nums text-muted-foreground">
                {draft.reading.density}%
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              aria-label={gt`Highlight density`}
              className="h-7 w-full cursor-pointer accent-primary"
              value={draft.reading.density}
              onChange={(event) => {
                const density = event.currentTarget.valueAsNumber;
                updateDraft((current) => ({
                  ...current,
                  reading: { ...current.reading, density },
                }));
              }}
            />
          </label>
          <p className="col-span-full text-xs leading-relaxed text-muted-foreground">
            {gt`Gloss formats sent prompts and completed replies on this Mac and saves its requests in its local history.`}{" "}
            {gt`Hover over a highlight to see its category.`}
          </p>
        </div>
        <GlossExamples saved={saved} draft={draft} onCompare={() => setCustomizing(true)} />
        <Collapsible open={customizing} onOpenChange={setCustomizing}>
          <CollapsibleTrigger
            ref={customizeTrigger}
            type="button"
            className="group flex w-full items-center gap-2 rounded-lg px-4 py-3.5 text-sm font-medium outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <SlidersHorizontalIcon aria-hidden="true" className="size-4 text-muted-foreground" />
            <T>Customize style</T>
            <ChevronDownIcon
              aria-hidden="true"
              className="ms-auto size-4 text-muted-foreground group-aria-expanded:rotate-180"
            />
          </CollapsibleTrigger>
          <CollapsiblePanel animate={false}>
            {customizing ? (
              <GlossStyleControls
                draft={draft.style}
                setDraft={(update) =>
                  updateDraft((current) => ({
                    ...current,
                    style: update(current.style),
                  }))
                }
                palettes={details?.palettes ?? {}}
                formKey={`${baseline}:${preset}:${reset}`}
              />
            ) : null}
          </CollapsiblePanel>
        </Collapsible>
        {customizing || changed ? (
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t border-border/70 bg-card px-4 py-3">
            {customizing ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  updateDraft((current) => ({
                    ...current,
                    style: DEFAULT_GLOSS_STYLE,
                    reading: DEFAULT_GLOSS_READING,
                  }));
                  setReset((version) => version + 1);
                }}
              >
                <T>Reset Gloss style</T>
              </Button>
            ) : null}
            {changed ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEdits(null);
                  setReset((version) => version + 1);
                  if (!customizing) customizeTrigger.current?.focus();
                }}
              >
                <T>Discard changes</T>
              </Button>
            ) : null}
            <Button type="submit" size="sm" disabled={!changed}>
              <T>Save style</T>
            </Button>
          </div>
        ) : null}
      </form>
      <SettingsRow
        {...searchableSetting("gloss-original")}
        devicePreference
        control={
          <GlossSelect
            label={gt`Hold to hide Gloss`}
            value={preferences.glossShortcut}
            options={GLOSS_SHORTCUTS.map((value) => ({
              value,
              label: value === "off" ? gt`Off` : value,
            }))}
            onChange={(glossShortcut) => updatePreferences({ glossShortcut })}
          />
        }
      />
      <SettingsRow
        {...searchableSetting("gloss-warm-replies")}
        description={gt`Format recent and background replies in advance.`}
        devicePreference
        control={
          <Switch
            aria-label={gt`Warm recent replies`}
            checked={preferences.warmGlossReplies}
            disabled={appearance === "off"}
            onCheckedChange={(warmGlossReplies) => updatePreferences({ warmGlossReplies })}
          />
        }
      />
    </SettingsSection>
  );
}
