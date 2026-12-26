import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import {
  BoldIcon,
  ItalicIcon,
  StrikethroughIcon,
  SunDimIcon,
  BlendIcon,
  IndentIncreaseIcon,
  IndentDecreaseIcon,
  EraserIcon,
  HighlighterIcon,
  TypeIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { glossInks } from "../../glossPreferences";
import type { Presentation } from "../../markdown/formatterPresentation";
import { submitGlossFeedback } from "../../markdown/glossClient";
import {
  difference,
  changedLines,
  mergeLines,
  isApplied,
  effects,
  roles,
  type Line,
  type Effect,
  feedbackBody,
  overlay,
  repaint,
  type Color,
  type Paint,
} from "../../markdown/glossFeedback";
import { selectedStarts } from "../../markdown/glossLines";
import { clickedMark, readDisplay, wholeReply } from "../../markdown/glossSelection";
import type { Corrections } from "../../markdown/useGlossCorrections";
import { useVoiceTranscriptionDestination } from "../../speech/useEnvironmentSpeechInput";
import { TextFieldSpeechControls, useTextFieldSpeech } from "../../speech/useTextFieldSpeech";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { toastManager } from "../ui/toast";
import { AssistantMessageBody } from "./TimelineRowParts";

export function GlossFeedbackEditor({
  draft,
  environmentId,
  renderPreview,
  close,
  commit,
}: {
  draft: NonNullable<Corrections["draft"]>;
  environmentId: EnvironmentId;
  renderPreview: (view: Presentation) => ReactNode;
  close: Corrections["close"];
  commit: Corrections["commit"];
}) {
  const gt = useGT();
  const { before, view, record, capabilities } = draft;
  const rich = capabilities.formats.length > 0;
  const formats = effects.filter((effect) =>
    effect === "soft" ? capabilities.soft : capabilities.formats.includes(effect),
  );
  const [selection, setSelection] = useState(draft.passage);
  const [ambiguous, setAmbiguous] = useState(draft.ambiguous);
  const [steps, setSteps] = useState<Array<{ marks: Paint[]; lines: Line[] }>>([]);
  const [highlight, setHighlight] = useState(view.highlights);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [retry, setRetry] = useState<ReturnType<typeof feedbackBody>>();
  const [unlinked, setUnlinked] = useState(false);
  const [withdrawRetry, setWithdrawRetry] = useState(false);
  const reply = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Start a long reply at the exact selected occurrence, retaining the surrounding text.
  useLayoutEffect(() => {
    const box = reply.current;
    const root = box?.querySelector<HTMLElement>(".chat-markdown");
    const start = draft.passage.ranges[0];
    if (!box || !root || !start) return;
    const { anchor } = readDisplay(root, record.text, undefined, start);
    if (anchor)
      box.scrollTop =
        anchor.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3;
  }, [draft, record.text]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const locked = busy || Boolean(retry) || withdrawRetry;
  const destination = useVoiceTranscriptionDestination();
  const local = Boolean(
    destination.onDevice || (destination.clientHost && !destination.cloudProvider),
  );
  const speech = useTextFieldSpeech({
    environmentId,
    ownerKey: record.key,
    textareaRef,
    text: comment,
    onTextChange: setComment,
    cleanup: false,
    disabled: !local || locked,
  });
  const dictating = speech.blocksSubmission || speech.preparing;
  const after = steps.at(-1)?.marks ?? before ?? [];
  const lines = steps.at(-1)?.lines ?? draft.lines;
  const lineDelta = changedLines(draft.lines, lines);
  const selected = selectedStarts(record.text, selection.ranges, lines, draft.lineOwners);
  const currentLine = selected[0];
  const lineChoices = roles.filter((role) => capabilities.lineRoles.includes(role));
  const names = {
    plain: gt`Plain text`,
    heading2: gt`Heading 2`,
    heading3: gt`Heading 3`,
    bullet: gt`Bullet list`,
    ordered: gt`Numbered list`,
    checkbox: gt`Checkbox`,
    checked: gt`Checked box`,
    term: gt`Term`,
    continuation: gt`Continuation`,
  };
  const labels = {
    bold: gt`Bold`,
    italic: gt`Italic`,
    strike: gt`Strikethrough`,
    dim: gt`Dim`,
    soft: gt`Soften tint`,
  };
  const icons = {
    bold: BoldIcon,
    italic: ItalicIcon,
    strike: StrikethroughIcon,
    dim: SunDimIcon,
    soft: BlendIcon,
  };
  const delta = difference(before ?? [], after);
  const preview = {
    ...view,
    corrections: overlay(view.corrections, delta),
    lines: mergeLines(view.lines ?? [], lineDelta),
  };
  const previous = record.history.at(-1);
  const changed = Boolean(delta.length || lineDelta.length || comment.trim());
  const tooBig =
    new TextEncoder().encode(comment).length > 8192 ||
    after.length > 4096 ||
    (before?.length ?? 0) > 4096 ||
    (lineDelta.length > 0 && lines.length > 4096) ||
    delta.length > 4096;
  const inks = {
    red: gt`Red`,
    orange: gt`Orange`,
    yellow: gt`Yellow`,
    green: gt`Green`,
    teal: gt`Teal`,
    blue: gt`Blue`,
    purple: gt`Purple`,
    pink: gt`Pink`,
  };
  const select = (range?: Range) => {
    if (!range || locked || draft.unmapped) return;
    const root = reply.current?.querySelector<HTMLElement>(".chat-markdown");
    if (!root || !root.contains(range.commonAncestorContainer) || range.collapsed) return;
    const { passage } = readDisplay(root, record.text, range);
    setAmbiguous(!passage.ranges.length);
    setSelection(passage);
  };
  const paint = (color: Color | null) => {
    const next = repaint(
      after,
      selection.ranges,
      highlight ? "highlight" : "ink",
      color ?? false,
      !rich,
    );
    if (difference(after, next).length) setSteps([...steps, { marks: next, lines }]);
  };
  const toggle = (effect: Effect) => {
    if (locked || !selection.ranges.length || !formats.includes(effect)) return;
    const next = repaint(
      after,
      selection.ranges,
      effect,
      !isApplied(after, selection.ranges, effect, true),
    );
    setSteps([...steps, { marks: next, lines }]);
  };
  const changeLine = (role?: Line["role"], depth = 0) => {
    const edits = selected.map((line) => ({
      ...line,
      role: role ?? line.role,
      depth: Math.max(0, Math.min(capabilities.maxDepth, line.depth + depth)),
    }));
    const next = mergeLines(lines, edits);
    if (changedLines(lines, next).length) setSteps([...steps, { marks: after, lines: next }]);
  };
  const save = async (withdraw: boolean) => {
    if (busy || dictating) return;
    if (!withdraw && !retry && (delta.length || lineDelta.length)) {
      // A custom Markdown island can replace its text with a chip. Refuse an
      // invisible correction, even if the source-side mapping succeeded.
      const root = reply.current?.querySelector<HTMLElement>(".chat-markdown");
      const snapshot = root && readDisplay(root, record.text, undefined, undefined, capabilities);
      const visible = snapshot?.before;
      if (
        !visible ||
        (lineDelta.length &&
          (snapshot.lines.length !== lines.length || changedLines(lines, snapshot.lines).length)) ||
        difference(visible, after).some((r) => record.text.slice(r.start, r.end).trim())
      ) {
        setFailure(gt`This passage can’t be matched safely. Comment on the whole reply instead.`);

        return;
      }
    }
    const pending =
      retry ??
      feedbackBody(
        record.text,
        view.result.resultId,
        before,
        after,
        comment,
        selection.ranges,
        draft.lines,
        lines,
      );
    const { changes } = pending;
    const body = { ...pending.body };
    if (unlinked) {
      if (record.text !== body.text || view.result.text !== body.text) return;
      delete body.resultId;
    }
    setBusy(true);
    setFailure(undefined);
    const result = await submitGlossFeedback(
      withdraw && previous ? { feedbackId: previous.feedbackId } : body,
      withdraw,
    );
    setBusy(false);
    if (withdraw ? result === "withdrawn" : result === "pending") {
      try {
        commit(
          withdraw
            ? record.history.slice(0, -1)
            : [
                ...record.history,
                {
                  feedbackId: body.feedbackId,
                  changes,
                  ...(pending.lines.length ? { lines: pending.lines } : {}),
                },
              ],
        );
        toastManager.add({
          type: "success",
          title: withdraw ? gt`Feedback withdrawn` : gt`Feedback saved`,
        });
      } catch {
        setFailure(
          gt`Gloss received the change. Free local storage and retry to update this view.`,
        );
        if (withdraw) setWithdrawRetry(true);
        else setRetry(pending);
      }
      return;
    }
    if (
      !withdraw &&
      result === "mismatch" &&
      body.resultId &&
      body.text === view.result.text &&
      body.text === record.text
    ) {
      setUnlinked(true);
      setRetry(pending);
      setFailure(gt`Gloss could not match the original result. Save without linking it?`);
      return;
    }
    if (result === "uncertain" || result === "unavailable") {
      if (withdraw) setWithdrawRetry(true);
      else setRetry(pending);
      setFailure(gt`No confirmation from Gloss. Retry to check this submission.`);
      return;
    }
    setRetry(undefined);
    setWithdrawRetry(false);
    setUnlinked(false);
    setFailure(
      result === "conflict"
        ? gt`Feedback ID conflict. Your changes are still here.`
        : result === "withdrawn"
          ? gt`This feedback was already withdrawn.`
          : gt`Gloss declined this request. Your changes are still here.`,
    );
  };
  const cancel = () => {
    if (!busy) {
      speech.cancel();
      close();
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <DialogPopup
        className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl"
        style={
          draft.replyWidth
            ? {
                // Leave space for the panel gutters and border without reflowing the reply.
                maxWidth: `clamp(34rem, calc(${draft.replyWidth}px + 2.5rem + 2px), 60rem)`,
              }
            : undefined
        }
        showCloseButton={false}
      >
        <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-3">
          <DialogTitle>{gt`Correct highlights`}</DialogTitle>
          {previous && !changed && !retry && (
            <Button
              variant="ghost-muted"
              size="sm"
              disabled={busy || dictating}
              onClick={() => void save(true)}
            >
              <Undo2Icon />
              {withdrawRetry ? gt`Retry withdrawal` : gt`Undo saved feedback`}
            </Button>
          )}
        </div>
        <div
          ref={reply}
          tabIndex={0}
          role="region"
          aria-label={gt`Whole reply`}
          data-workspace-area="conversation"
          className="group/reply min-h-16 overflow-auto scrollbar-gutter-both px-2 py-1 select-text focus-visible:outline-none"
          onKeyDown={(event) => {
            if (
              (event.metaKey || event.ctrlKey) &&
              !event.altKey &&
              !event.shiftKey &&
              selection.ranges.length
            ) {
              const effect =
                event.key.toLowerCase() === "b"
                  ? "bold"
                  : event.key.toLowerCase() === "i"
                    ? "italic"
                    : undefined;
              if (effect && formats.includes(effect)) {
                event.preventDefault();
                toggle(effect);
                return;
              }
            }
            if (
              event.target !== event.currentTarget ||
              (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
            )
              return;
            const sel = event.currentTarget.ownerDocument.getSelection();
            const root = event.currentTarget.querySelector<HTMLElement>(".chat-markdown");
            if (!sel || !root) return;
            event.preventDefault();
            if (!root.contains(sel.anchorNode)) {
              const first = selection.ranges[0];
              const anchor = first && readDisplay(root, record.text, undefined, first).anchor;
              sel.collapse(anchor?.startContainer ?? root, anchor?.startOffset ?? 0);
            }
            sel.modify(
              event.shiftKey ? "extend" : "move",
              event.key === "ArrowLeft" ? "left" : "right",
              event.altKey || event.ctrlKey ? "word" : "character",
            );
          }}
          onMouseUp={(event) => {
            const selected = event.currentTarget.ownerDocument.getSelection();
            if (selected?.rangeCount && !selected.isCollapsed) select(selected.getRangeAt(0));
            else select(clickedMark(event.target));
          }}
          onKeyUp={(event) => {
            const selected = event.currentTarget.ownerDocument.getSelection();
            if (selected?.rangeCount) select(selected.getRangeAt(0));
          }}
        >
          {/* The dialog portal sits outside the chat. Restore the theme scope without
              registering another citation, read-aloud target or timeline row. */}
          <div
            data-message-role="assistant"
            className="mx-auto"
            style={{ maxWidth: draft.replyWidth }}
          >
            <AssistantMessageBody className="group-focus-visible/reply:ring-2 group-focus-visible/reply:ring-inset group-focus-visible/reply:ring-ring/60">
              {renderPreview(preview)}
            </AssistantMessageBody>
          </div>
        </div>
        <div className="flex flex-col gap-3 p-4">
          <div
            className="flex min-w-0 items-center gap-1 text-muted-foreground text-xs"
            aria-live="polite"
          >
            {selection.label ? (
              <>
                <span className="truncate text-foreground">“{selection.label}”</span>
                <Button
                  size="icon-micro"
                  variant="ghost"
                  aria-label={gt`Whole reply`}
                  disabled={locked}
                  onClick={() => setSelection(wholeReply)}
                >
                  <XIcon />
                </Button>
              </>
            ) : ambiguous || !before ? (
              gt`This passage can’t be matched safely. Comment on the whole reply instead.`
            ) : (
              gt`Select text to format it, or comment on the whole reply.`
            )}
          </div>
          {before && !draft.unmapped && (
            <div className="flex flex-col gap-1">
              {(formats.length > 0 || lineChoices.length > 0) && (
                <div className="flex flex-wrap items-center gap-1">
                  {formats.map((effect) => {
                    const Icon = icons[effect];
                    const pressed = isApplied(after, selection.ranges, effect, true);
                    return (
                      <Button
                        key={effect}
                        size="icon-sm"
                        variant={pressed ? "secondary" : "ghost-muted"}
                        aria-label={labels[effect]}
                        title={labels[effect]}
                        aria-pressed={pressed}
                        disabled={locked || !selection.ranges.length}
                        onClick={() => toggle(effect)}
                      >
                        <Icon />
                      </Button>
                    );
                  })}
                  {lineChoices.length > 0 && (
                    <>
                      <select
                        aria-label={gt`Line style`}
                        className="ms-auto h-7 max-w-40 truncate rounded-md border bg-background px-2 text-xs disabled:opacity-60"
                        disabled={locked || !selected.length}
                        value={
                          selected.every((l) => l.role === currentLine?.role)
                            ? (currentLine?.role ?? "")
                            : ""
                        }
                        onChange={(event) => changeLine(event.currentTarget.value as Line["role"])}
                      >
                        <option value="" disabled>{gt`Line style`}</option>
                        {lineChoices.map((role) => (
                          <option
                            key={role}
                            value={role}
                            disabled={
                              role === "continuation" &&
                              selected.some((l) => l.start === lines[0]?.start)
                            }
                          >
                            {names[role]}
                          </option>
                        ))}
                      </select>
                      {capabilities.maxDepth > 0 && (
                        <>
                          <Button
                            size="icon-sm"
                            variant="ghost-muted"
                            aria-label={gt`Outdent`}
                            title={gt`Outdent`}
                            disabled={locked || !selected.some((l) => l.depth > 0)}
                            onClick={() => changeLine(undefined, -1)}
                          >
                            <IndentDecreaseIcon />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost-muted"
                            aria-label={gt`Indent`}
                            title={gt`Indent`}
                            disabled={
                              locked || !selected.some((l) => l.depth < capabilities.maxDepth)
                            }
                            onClick={() => changeLine(undefined, 1)}
                          >
                            <IndentIncreaseIcon />
                          </Button>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <div className="me-auto flex items-center rounded-lg bg-muted p-0.5 sm:me-0">
                  <Button
                    size="compact"
                    variant={!highlight ? "outline" : "ghost"}
                    aria-pressed={!highlight}
                    onClick={() => setHighlight(false)}
                  >
                    <TypeIcon />
                    {gt`Text`}
                  </Button>
                  <Button
                    size="compact"
                    variant={highlight ? "outline" : "ghost"}
                    aria-pressed={highlight}
                    onClick={() => setHighlight(true)}
                  >
                    <HighlighterIcon />
                    {gt`Highlight`}
                  </Button>
                </div>
                <div className="flex items-center gap-0.5 max-sm:order-last max-sm:w-full max-sm:justify-between">
                  {glossInks.map((ink) => {
                    const color: Color = highlight ? (("highlight-" + ink) as Color) : ink;
                    const pressed = isApplied(
                      after,
                      selection.ranges,
                      highlight ? "highlight" : "ink",
                      color,
                    );
                    return (
                      <Button
                        key={ink}
                        size="icon-sm"
                        variant="ghost"
                        aria-label={inks[ink]}
                        title={inks[ink]}
                        aria-pressed={pressed}
                        disabled={locked || !selection.ranges.length}
                        onClick={() => paint(color)}
                      >
                        <span
                          className="gloss-color-swatch size-4 rounded-full border-2 in-aria-pressed:ring-2 in-aria-pressed:ring-inset in-aria-pressed:ring-foreground"
                          data-gloss-color={ink}
                          data-gloss-swatch-highlight={highlight || undefined}
                        />
                      </Button>
                    );
                  })}
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={locked || !selection.ranges.length}
                  onClick={() => paint(null)}
                >
                  <EraserIcon />
                  {gt`Clear`}
                </Button>
                <Button
                  size="icon-sm"
                  className="sm:ms-auto"
                  variant="ghost-muted"
                  aria-label={gt`Undo`}
                  title={gt`Undo`}
                  disabled={locked || !steps.length}
                  onClick={() => setSteps(steps.slice(0, -1))}
                >
                  <Undo2Icon />
                </Button>
              </div>
            </div>
          )}
          <div className="flex items-end rounded-lg border bg-background/60 p-2 focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring">
            <textarea
              ref={textareaRef}
              rows={2}
              className="min-w-0 flex-1 resize-none bg-transparent px-1 text-sm outline-none"
              aria-label={gt`Comment`}
              placeholder={
                selection.label ? gt`Comment on this phrase…` : gt`Comment on this reply…`
              }
              readOnly={locked || speech.freezesEditor}
              value={comment}
              onChange={(event) => setComment(event.currentTarget.value)}
            />
            {local && <TextFieldSpeechControls speech={speech} disabled={locked} />}
          </div>
          {(failure || tooBig) && (
            <div role="alert" className="text-sm text-warning-foreground">
              {tooBig ? gt`Shorten the comment or make fewer edits.` : failure}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={cancel}>{gt`Cancel`}</Button>
            <Button
              size="sm"
              disabled={busy || dictating || withdrawRetry || !changed || tooBig}
              onClick={() => void save(false)}
            >
              {unlinked ? gt`Save unlinked` : retry ? gt`Retry` : gt`Save feedback`}
            </Button>
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
