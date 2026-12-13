import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useState, useEffect } from "react";
import { Link2Icon } from "lucide-react";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useSamples, dayMs, pairKey } from "../workspaceObservations";
import { type AgentRow, filterConnections } from "./agentMap.logic";
import { Button } from "./ui/button";
import { Popover, PopoverTrigger, PopoverPopup } from "./ui/popover";
import { Select, SelectTrigger, SelectValue, SelectItem, SelectPopup } from "./ui/select";

const preferences = Schema.Struct({
  mode: Schema.Literals(["relevant", "all", "delegations"]),
  days: Schema.Literals([1, 3, 7, 30]),
  hidden: Schema.Array(Schema.String),
  kept: Schema.optionalKey(Schema.Array(Schema.String)),
});
export function useAgentConnections(original: Map<string, AgentRow>) {
  const gt = useGT();
  const [prefs, update] = useLocalStorage(
    "t3code:map-connections",
    { mode: "relevant", days: 1, hidden: [] },
    preferences,
  );
  const { rows: messages, error } = useSamples("contact");
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refresh ages only while the map is open
  useEffect(() => {
    const handle = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(handle);
  }, []);
  const latest = new Map<string, number>();
  for (const m of messages) latest.set(m.pair, Math.max(latest.get(m.pair) ?? 0, m.time));
  const { rows, links } = filterConnections(original, prefs, now, dayMs, (a, b) =>
    latest.get(pairKey(a, b)),
  );
  const modes = {
    relevant: gt`Relevant`,
    all: gt`All connections`,
    delegations: gt`Delegations only`,
  };
  const controls = (
    <Popover>
      <PopoverTrigger render={<Button size="sm" variant="ghost" />}>
        <Link2Icon />
        {gt`Connections`}
      </PopoverTrigger>
      <PopoverPopup width="lg" padding="compact" align="end">
        <div className="space-y-3 p-2 text-sm">
          <div className="flex items-center justify-between gap-2">
            <Select
              value={prefs.mode}
              onValueChange={(mode) => {
                if (mode) update({ ...prefs, mode });
              }}
            >
              <SelectTrigger size="compact" aria-label={gt`Connection filter`}>
                <SelectValue>{modes[prefs.mode]}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {Object.entries(modes).map(([v, label]) => (
                  <SelectItem key={v} value={v}>
                    {label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            {prefs.mode === "relevant" && (
              <Select
                value={prefs.days}
                onValueChange={(days) => {
                  if (days) update({ ...prefs, days });
                }}
              >
                <SelectTrigger size="compact" aria-label={gt`Stale after`}>
                  <SelectValue>
                    {prefs.days === 1 ? gt`24 hours` : gt`${{ days: prefs.days }} days`}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {[1, 3, 7, 30].map((days) => (
                    <SelectItem key={days} value={days}>
                      {days === 1 ? gt`24 hours` : gt`${{ days }} days`}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {prefs.mode === "relevant"
              ? gt`Older launches from inactive threads appear separately unless a recent message was observed.`
              : prefs.mode === "all"
                ? gt`Shows hidden connections too. Switch to Relevant to apply your choices.`
                : gt`Only delegated tasks stay connected.`}
          </p>
          {error && <p>{gt`Local history is unavailable.`}</p>}
          <div className="max-h-72 divide-y overflow-auto">
            {links.map(({ id, parent, child, age, contact, hidden, stale }) => (
              <div key={id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs text-muted-foreground">{parent.shell.title}</div>
                  <div className="truncate">{child.shell.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {child.edge === "launch" ? gt`Launch` : gt`Delegation`}
                    {age >= 1 &&
                      " · " +
                        (contact
                          ? gt`Last observed message ${{ days: age }}d ago`
                          : gt`Started ${{ days: age }}d ago`)}
                    {stale && prefs.mode === "relevant" && !hidden && " · " + gt`Auto-hidden`}
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    update({
                      ...prefs,
                      mode: "relevant",
                      hidden:
                        hidden || stale
                          ? prefs.hidden.filter((k) => k !== id)
                          : [...prefs.hidden, id],
                      kept:
                        hidden || stale
                          ? [...(prefs.kept ?? []), id]
                          : (prefs.kept ?? []).filter((k) => k !== id),
                    })
                  }
                >
                  {hidden || stale ? gt`Restore` : gt`Hide`}
                </Button>
              </div>
            ))}
            {!links.length && (
              <p className="text-xs text-muted-foreground">{gt`No connections in active work`}</p>
            )}
          </div>
          {!!prefs.hidden.length && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                update({ ...prefs, hidden: [], kept: [...(prefs.kept ?? []), ...prefs.hidden] })
              }
            >{gt`Restore all hidden connections`}</Button>
          )}
        </div>
      </PopoverPopup>
    </Popover>
  );
  return { rows, controls };
}
