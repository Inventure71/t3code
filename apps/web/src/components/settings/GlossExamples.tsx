import { Fragment, useEffect, useState } from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { msg, T, useGT, useMessages } from "gt-react";

import { recentGlossExample } from "../../markdown/glossConversation";
import { markdownPlainText } from "../chat/timelineMinimapItems";
import type { useFormatterSettings, GlossReading } from "../../customAppearancePreferences";
import type { GlossStyle } from "../../glossPreferences";
import { useGlossModelRevision } from "../../markdown/glossClient";
import { previewGlossStyle } from "../../markdown/formatterPresentation";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Columns2Icon, EyeIcon, TextQuoteIcon } from "lucide-react";

export type GlossSelection = {
  appearance: ReturnType<typeof useFormatterSettings>[0];
  style: GlossStyle;
  reading: GlossReading;
};

const examples = {
  short: {
    title: msg("Short"),
    text: msg("Maya confirmed the $80 refund for Friday."),
  },
  medium: {
    title: msg("Medium"),
    text: msg(
      "Ada approved the release for December 15. The migration succeeded, and the final cost was $40.",
    ),
  },
  long: {
    title: msg("Long"),
    text: msg(
      "On October 8, Priya and Leo reviewed the rollout in Barcelona. The payments migration succeeded and reduced processing time by 30%, but the first export failed because a permission was missing. The team restored access and verified the retry with three test accounts.\n\nThe next step is to send the release notes to Atlas on Monday. Priya will confirm the $1,200 support budget, and Leo will check whether the monitoring alert needs a lower threshold. The evening launch remains tentative until the last accessibility check is complete.",
    ),
  },
} as const;
type Example = keyof typeof examples;
type Preview = ReturnType<typeof previewGlossStyle>;
type ExampleCache = Map<string, Preview>;

function GlossExampleNote({
  sample,
  selection,
  title,
  revision,
  cache,
}: {
  sample: string;
  selection: GlossSelection;
  title?: string | undefined;
  revision: number | null;
  cache: ExampleCache;
}) {
  const gt = useGT();
  const model = useGlossModelRevision(revision !== null);
  const key = JSON.stringify([sample, selection.style, model]);
  const enabled =
    revision !== null && selection.appearance !== "off" && selection.reading.density > 0;
  const [result, setResult] = useState<{
    key: string;
    revision: number;
    paint: Awaited<Preview>;
  } | null>(null);
  const current = enabled && result?.key === key && result.revision === revision ? result : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Synchronizes the selected example with Gloss without submitting each intermediate draft.
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const timer = setTimeout(
      () => {
        let request = cache.get(key);
        if (!request) {
          const [text, style] = JSON.parse(key) as [string, GlossStyle];
          request = previewGlossStyle(text, style);
          cache.set(key, request);
          if (cache.size > 24) cache.delete(cache.keys().next().value!);
          void request.then((paint) => {
            if (!paint && cache.get(key) === request) cache.delete(key);
          });
        }
        void request.then((paint) => {
          if (active) setResult({ key, revision, paint });
        });
      },
      cache.has(key) ? 0 : 160,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [cache, enabled, key, revision]);

  return (
    <section aria-label={title} className="flex min-w-0 flex-col">
      {title ? <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</h4> : null}
      <div
        aria-busy={enabled && !current}
        className="chat-markdown max-h-56 overflow-y-auto flex-1 rounded-lg border border-border/60 bg-background/80 px-4 py-3.5 text-base leading-7 text-pretty whitespace-pre-wrap"
      >
        {current?.paint
          ? toJsxRuntime(
              current.paint(selection.appearance === "highlights", selection.reading.density),
              { Fragment, jsx, jsxs },
            )
          : sample}
      </div>
      {current?.paint === null ? (
        <p
          role="status"
          className="mt-1 text-xs text-muted-foreground"
        >{gt`Gloss is unavailable`}</p>
      ) : null}
    </section>
  );
}

export function GlossExamples({
  saved,
  draft,
  onCompare,
}: {
  saved: GlossSelection;
  draft: GlossSelection;
  onCompare: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [example, setExample] = useState<Example | "prompt" | "reply">("medium");
  const [recent, setRecent] = useState<ReturnType<typeof recentGlossExample>>();
  const original = example === "prompt" || example === "reply";
  function preview(selection: GlossSelection) {
    return example === "prompt" && selection.reading.prompts !== "inherit"
      ? { ...selection, appearance: selection.reading.prompts }
      : selection;
  }
  const [comparing, setComparing] = useState(false);
  const [revision, setRevision] = useState<number | null>(null);
  const [cache] = useState<ExampleCache>(() => new Map());
  const sample = original ? (recent?.[example] ?? "") : m(examples[example].text);

  return (
    <div className="mx-4 rounded-xl border border-border/60 bg-muted/35 p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <TextQuoteIcon aria-hidden="true" className="me-1 size-4 text-muted-foreground" />
          <h3 className="text-sm font-medium">{gt`Example note`}</h3>
          <Select
            onOpenChange={(open) => {
              if (!open) return;
              const latest = recentGlossExample();
              if (latest) {
                const excerpt = (value: string) =>
                  value
                    .split(/\n{2,}/)
                    .slice(0, 5)
                    .map((block) => markdownPlainText(block))
                    .filter(Boolean)
                    .join("\n\n");
                setRecent({ prompt: excerpt(latest.prompt), reply: excerpt(latest.reply) });
              }
            }}
            value={example}
            onValueChange={(value) => {
              if (value === "prompt" || value === "reply") {
                setExample(value);
                setRevision(null);
                setComparing(false);
                return;
              }
              if (value === "short" || value === "medium" || value === "long") setExample(value);
            }}
          >
            <SelectTrigger variant="ghost" size="compact" aria-label={gt`Example length`}>
              <SelectValue>
                {example === "prompt"
                  ? gt`Last prompt`
                  : example === "reply"
                    ? gt`Last reply`
                    : m(examples[example].title)}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {(["short", "medium", "long"] as const).map((value) => (
                <SelectItem key={value} value={value}>
                  {m(examples[value].title)}
                </SelectItem>
              ))}
              {recent?.prompt && <SelectItem value="prompt">{gt`Last prompt`}</SelectItem>}
              {recent?.reply && <SelectItem value="reply">{gt`Last reply`}</SelectItem>}
            </SelectPopup>
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="compact"
            variant={comparing ? "outline" : "ghost"}
            aria-pressed={comparing}
            onClick={() => {
              if (!comparing) onCompare();
              setComparing(!comparing);
              setRevision((value) => (value ?? 0) + 1);
            }}
          >
            <Columns2Icon aria-hidden="true" />
            <T>Compare</T>
          </Button>
          {!comparing ? (
            <Button
              type="button"
              size="compact"
              variant="default"
              disabled={preview(draft).appearance === "off"}
              onClick={() => setRevision((value) => (value ?? 0) + 1)}
            >
              <EyeIcon aria-hidden="true" />
              <T>Preview style</T>
            </Button>
          ) : null}
        </div>
      </div>
      <div className={comparing ? "grid gap-3 @xl:grid-cols-2" : undefined}>
        <GlossExampleNote
          sample={sample}
          selection={preview(comparing ? saved : draft)}
          title={comparing ? gt`Saved style` : undefined}
          revision={revision}
          cache={cache}
        />
        {comparing ? (
          <GlossExampleNote
            sample={sample}
            selection={preview(draft)}
            title={gt`Draft style`}
            revision={revision}
            cache={cache}
          />
        ) : null}
      </div>
    </div>
  );
}
