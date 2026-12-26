import { useGT } from "gt-react";
import { BookmarkIcon } from "lucide-react";
import { memo } from "react";

import { cn } from "~/lib/utils";
import type { StashScope } from "../../customFrontendPreferences";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ComposerBanner } from "./ComposerBanner";

export const ComposerStashBadge = memo(function ComposerStashBadge(props: {
  count: number;
  scopeCounts?: Readonly<Record<StashScope, number>> | undefined;
  menuOpen: boolean;
  /** Bumped per stash; each new key replays the pulse. 0 means never pulsed. */
  pulseKey: number;
  onToggleMenu: () => void;
}) {
  const gt = useGT();
  const { scopeCounts } = props;
  if ((scopeCounts?.all ?? props.count) === 0) return null;
  const countsLabel = scopeCounts
    ? gt`Thread stashes: ${{ thread: scopeCounts.thread }} · Group stashes: ${{ group: scopeCounts.group }} · Project stashes: ${{ project: scopeCounts.project }} · All stashes: ${{ all: scopeCounts.all }}`
    : undefined;
  const pulsed = props.pulseKey > 0;
  const count = (
    <ComposerBanner.Count
      // Remounting the count per stash restarts its CSS pulse; no timer has to end it.
      key={props.pulseKey}
      className={cn(
        "text-muted-foreground",
        scopeCounts && "min-w-0",
        pulsed &&
          "animate-stash-pulse-count transition-[opacity,translate] duration-180 ease-out starting:translate-y-0.5 starting:opacity-0 motion-reduce:transition-none",
      )}
    >
      {scopeCounts ? (
        <>
          {scopeCounts.thread}
          <ComposerBanner.Separator />
          {scopeCounts.group}
          <ComposerBanner.Separator />
          {scopeCounts.project}
          <ComposerBanner.Separator />
          {scopeCounts.all}
        </>
      ) : (
        props.count
      )}
    </ComposerBanner.Count>
  );

  const row = (
    <ComposerBanner.Row
      render={<button type="button" />}
      data-prompt-stash-badge="true"
      aria-label={
        countsLabel
          ? gt`Open stash. ${{ counts: countsLabel }}`
          : gt`Stashed prompts: ${{ count: props.count }}. Open stash.`
      }
      aria-expanded={props.menuOpen}
      className={cn(
        "transition-colors duration-200",
        props.menuOpen && "pointer-events-none",
        props.menuOpen ? "text-foreground" : "text-muted-foreground hover:text-foreground",
        // The button keeps its identity (focus, hover) across stashes. Swapping between two
        // identical keyframes restarts the row's animation instead.
        pulsed &&
          (props.pulseKey % 2 === 0 ? "animate-stash-pulse-row-alt" : "animate-stash-pulse-row"),
      )}
      onPointerDown={(event) => event.preventDefault()}
      onClick={props.onToggleMenu}
    >
      {scopeCounts ? (
        <>
          <ComposerBanner.Content>{count}</ComposerBanner.Content>
          <ComposerBanner.Actions className="pe-2">
            <BookmarkIcon aria-hidden className="size-3" />
          </ComposerBanner.Actions>
        </>
      ) : (
        <>
          <ComposerBanner.Icon>
            <BookmarkIcon />
          </ComposerBanner.Icon>
          <ComposerBanner.Content>
            {gt({ context: "noun, saved prompts set aside for later" })`Stash`}
          </ComposerBanner.Content>
          <ComposerBanner.Actions>{count}</ComposerBanner.Actions>
        </>
      )}
    </ComposerBanner.Row>
  );
  return (
    <ComposerBanner.Root
      density="comfortable"
      width="content"
      data-composer-shoulder-tab
      className="ml-auto"
    >
      {countsLabel ? (
        <Tooltip>
          <TooltipTrigger render={row} />
          <TooltipPopup>{countsLabel}</TooltipPopup>
        </Tooltip>
      ) : (
        row
      )}
    </ComposerBanner.Root>
  );
});
