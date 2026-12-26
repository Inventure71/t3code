import { Input as TimerInput } from "../ui/input";
import { focusShortcut, attentionShortcut, useFocusSession } from "../../customFocus";
import { useState } from "react";
import { toggleFocus, useFocusMode } from "../../customFocus";
import { cn } from "../../lib/utils";
import {
  ActivityIcon,
  ChevronDownIcon,
  CircleHelpIcon,
  ListTreeIcon,
  RotateCcwIcon,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { msg, T, useGT, useMessages } from "gt-react";

import {
  FOCUS_SCOPES,
  STASH_SCOPES,
  useCustomFrontendPreferences,
} from "../../customFrontendPreferences";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const STASH_SCOPE_LABELS = {
  thread: msg("Thread"),
  all: msg("All projects"),
  project: msg("Project"),
  group: msg("Thread group"),
};

export function CustomSidebarAndComposerSettings() {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const [values, update] = useCustomFrontendPreferences();

  return (
    <div className="space-y-5">
      <SidebarSample />
      <SettingsSection title={gt`Working`}>
        <SettingsRow
          {...setting("custom-sidebar-urgent")}
          devicePreference
          control={
            <Switch
              aria-label={gt`Show Needs you section`}
              checked={values.showUrgentThreads}
              onCheckedChange={(showUrgentThreads) => update({ showUrgentThreads })}
            />
          }
        />
        <SettingsRow
          {...setting("custom-sidebar-working-inside")}
          devicePreference
          control={
            <Switch
              aria-label={gt`Keep running threads inside their groups`}
              checked={values.workingInsideGroups}
              onCheckedChange={(workingInsideGroups) => update({ workingInsideGroups })}
            />
          }
        />
        <SettingsRow
          {...setting("custom-sidebar-home")}
          aria-disabled={values.workingInsideGroups}
          description={gt`Keep the original group visible while its running threads appear in Working.`}
          devicePreference
          control={
            <Switch
              disabled={values.workingInsideGroups}
              aria-label={gt`Keep working groups in place`}
              checked={values.keepWorkingGroupPlace}
              onCheckedChange={(keepWorkingGroupPlace) => update({ keepWorkingGroupPlace })}
            />
          }
        />
        <SettingsRow
          {...setting("custom-sidebar-working")}
          aria-disabled={values.workingInsideGroups}
          devicePreference
          control={
            <Switch
              disabled={values.workingInsideGroups}
              aria-label={gt`Show groups in Working`}
              checked={values.groupWorkingThreads}
              onCheckedChange={(groupWorkingThreads) => update({ groupWorkingThreads })}
            />
          }
        />
      </SettingsSection>
      <SettingsSection title={gt`Thread groups`}>
        <SettingsRow
          {...setting("custom-sidebar-two-line-pills")}
          description={gt`Turn off to use the thread row layout from Appearance.`}
          devicePreference
          control={
            <Switch
              aria-label={gt`Two-line thread pills`}
              checked={values.twoLineThreadPills}
              onCheckedChange={(twoLineThreadPills) => update({ twoLineThreadPills })}
            />
          }
        />
        <SettingsRow
          {...setting("custom-sidebar-group-icons")}
          devicePreference
          control={
            <Switch
              aria-label={gt`Show thread group icons`}
              checked={values.showThreadGroupIcons}
              onCheckedChange={(showThreadGroupIcons) => update({ showThreadGroupIcons })}
            />
          }
        />
        <SettingsRow
          {...setting("custom-sidebar-count")}
          devicePreference
          control={
            <Switch
              aria-label={gt`Running counts on groups`}
              checked={values.showGroupRunningCounts}
              onCheckedChange={(showGroupRunningCounts) => update({ showGroupRunningCounts })}
            />
          }
        />
        <SettingsRow
          {...setting("custom-sidebar-smart")}
          description={gt`Let collapsed groups show unread results and pending decisions.`}
          devicePreference
          control={
            <Switch
              aria-label={gt`Smart view`}
              checked={values.smartGroupView}
              onCheckedChange={(smartGroupView) => update({ smartGroupView })}
            />
          }
        />
        <SettingsRow
          {...setting("custom-sidebar-last-visited")}
          aria-disabled={!values.smartGroupView}
          devicePreference
          control={
            <Switch
              aria-label={gt`Keep last visited thread in Smart view`}
              disabled={!values.smartGroupView}
              checked={values.keepLastVisitedInSmartView}
              onCheckedChange={(keepLastVisitedInSmartView) =>
                update({ keepLastVisitedInSmartView })
              }
            />
          }
        />
      </SettingsSection>
      <SettingsSection title={gt`Composer`}>
        <SettingsRow
          {...setting("custom-sidebar-stash")}
          description={gt`Threads without a group use their project. All stashes are available from the composer.`}
          devicePreference
          control={
            <Select
              value={values.stashScope}
              onValueChange={(value) => {
                const stashScope = STASH_SCOPES.find((scope) => scope === value);
                if (stashScope) update({ stashScope });
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`Prompt stash scope`}>
                <SelectValue>{m(STASH_SCOPE_LABELS[values.stashScope])}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {STASH_SCOPES.map((scope) => (
                  <SelectItem key={scope} value={scope}>
                    {m(STASH_SCOPE_LABELS[scope])}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>
    </div>
  );
}

export function ResetCustomPreferences({ onReset }: { readonly onReset: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="compact" variant="ghost-muted" onClick={() => setOpen(true)}>
        <RotateCcwIcon aria-hidden="true" />
        <T>Reset custom preferences</T>
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>Reset custom preferences</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                Restore all custom settings on this device? Your stashes and message drafts will
                stay.
              </T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                onReset();
                setOpen(false);
              }}
            >
              <T>Reset</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}

function SidebarSample() {
  const gt = useGT();
  const [values] = useCustomFrontendPreferences();
  const showBelow = !values.workingInsideGroups;
  const row = (title: string, active: boolean) => (
    <div
      className={cn(
        "flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs",
        active ? "bg-primary/10 text-foreground" : "text-muted-foreground",
      )}
    >
      <div className="truncate">
        {title}
        {values.twoLineThreadPills && (
          <div className="text-3xs text-muted-foreground">{gt`Desktop`}</div>
        )}
      </div>
      {active && <ActivityIcon className="size-3.5 text-info-foreground" />}
    </div>
  );
  const heading = (
    <div className="flex items-center gap-1.5 rounded-lg bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
      <ChevronDownIcon className="size-3" />
      {values.showThreadGroupIcons && <ListTreeIcon className="size-3.5" />}
      {gt`Release notes`}
      {values.showGroupRunningCounts && (
        <span className="ms-auto flex items-center gap-1">
          <ActivityIcon className="size-3" />1
        </span>
      )}
    </div>
  );
  return (
    <div
      aria-label={gt`Sidebar preview`}
      role="img"
      className="grid gap-3 rounded-xl border border-border/70 bg-muted/25 p-3 @lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
    >
      <div className="space-y-1">
        {values.showUrgentThreads && (
          <div className="flex items-center gap-2 rounded-lg border border-error-foreground/65 bg-error/12 px-2 py-1 text-xs font-semibold text-error-foreground">
            <CircleHelpIcon className="size-3.5" />
            {gt`Needs you`}
          </div>
        )}
        {(!showBelow || values.keepWorkingGroupPlace) && heading}
        {!showBelow && row(gt`Run tests`, true)}
        {(!values.smartGroupView || values.keepLastVisitedInSmartView) &&
          row(gt`Review changes`, false)}
      </div>
      <div className="space-y-1">
        <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
          {showBelow ? gt`Working` : gt`Sidebar preview`}
        </div>
        {showBelow && values.groupWorkingThreads && heading}
        {showBelow ? (
          row(gt`Run tests`, true)
        ) : (
          <div className="space-y-2 px-2 py-1 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <ActivityIcon className="size-3.5 text-info-foreground" />
              {gt`Working`}
            </div>
            <div className="flex items-center gap-2">
              <span className="mx-1 size-1.5 rounded-full bg-warning" />
              {gt`Waiting`}
            </div>
            <div className="flex items-center gap-2">
              <span className="mx-1 size-1.5 rounded-full bg-success" />
              {gt`Completed`}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function FocusSettings() {
  const gt = useGT();
  const locked = useFocusSession() > 0;
  const active = useFocusMode();
  const [prefs, update] = useCustomFrontendPreferences();
  const setting = useSearchableSetting();
  const scopes = {
    thread: gt`Current thread`,
    project: gt`Current project`,
    active: gt`All active work`,
  };
  const options = [
    ["focusSidebar", gt`Filter sidebar`],
    ["focusRipple", gt`Dim Ripple`],
    ["focusTools", gt`Hide successful tool calls`],
    ["focusReading", gt`Emphasize replies and composer`],
  ] as const;
  return (
    <div className="space-y-5">
      <SettingsSection title={gt`Focus`} hideTitle>
        <SettingsRow
          {...setting("custom-focus")}
          description={gt`Right-click Focus in chat to choose Lockdown or a timer. Press ${attentionShortcut} for urgent requests.`}
          control={
            <div className="flex items-center gap-3">
              <kbd className="font-mono text-xs text-muted-foreground">{focusShortcut}</kbd>

              <Switch
                disabled={locked}
                checked={active}
                onCheckedChange={toggleFocus}
                aria-label={gt`Focus mode`}
              />
            </div>
          }
        />
      </SettingsSection>
      <SettingsSection title={gt`Focus timer`}>
        <SettingsRow
          title={gt`Default minutes`}
          control={
            <div className="w-24">
              <TimerInput
                key={prefs.focusMinutes}
                type="number"
                size="sm"
                min={1}
                max={1440}
                aria-label={gt`Default minutes`}
                disabled={locked}
                defaultValue={prefs.focusMinutes}
                onBlur={(e) => {
                  const n = Number(e.target.value);
                  if (!locked && Number.isInteger(n) && n >= 1 && n <= 1440)
                    update({ focusMinutes: n });
                  else e.target.value = String(prefs.focusMinutes);
                }}
              />
            </div>
          }
        />
        {(
          [
            ["focusAutoLock", gt`Start a timer with the Focus shortcut or button`],
            ["focusKeep", gt`Stay focused after the timer ends`],
            ["focusNotify", gt`Notify me when the timer ends`],
            ["focusCountdown", gt`Show countdown in header`],
            ["focusEmergency", gt`Allow emergency unlock with a 15-second hold`],
          ] as const
        ).map(([key, label]) => (
          <SettingsRow
            key={key}
            title={label}
            control={
              <Switch
                disabled={locked}
                checked={prefs[key]}
                aria-label={label}
                onCheckedChange={(v) => update({ [key]: v })}
              />
            }
          />
        ))}
      </SettingsSection>
      <SettingsSection title={gt`While focused`}>
        <SettingsRow
          {...setting("custom-focus-scope")}
          aria-disabled={locked || !prefs.focusSidebar}
          devicePreference
          control={
            <Select
              value={prefs.focusScope}
              disabled={locked || !prefs.focusSidebar}
              onValueChange={(value) => {
                const focusScope = FOCUS_SCOPES.find((scope) => scope === value);
                if (focusScope) update({ focusScope });
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`Show in sidebar`}>
                <SelectValue>{scopes[prefs.focusScope]}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {FOCUS_SCOPES.map((scope) => (
                  <SelectItem key={scope} value={scope}>
                    {scopes[scope]}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        {options.map(([key, label]) => (
          <SettingsRow
            key={key}
            devicePreference
            title={label}
            control={
              <Switch
                disabled={locked}
                checked={prefs[key]}
                onCheckedChange={(v) => update({ [key]: v })}
                aria-label={label}
              />
            }
          />
        ))}
      </SettingsSection>
    </div>
  );
}
