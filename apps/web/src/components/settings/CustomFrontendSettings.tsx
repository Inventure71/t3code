import { msg, T, useGT, useMessages } from "gt-react";

import { STASH_SCOPES, useCustomFrontendPreferences } from "../../customFrontendPreferences";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const STASH_SCOPE_LABELS = {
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
    <SettingsSection title={gt`Sidebar & Composer`} hideTitle>
      <SettingsRow
        {...setting("custom-sidebar-urgent")}
        devicePreference
        control={
          <Switch
            aria-label={gt`Show Urgent section`}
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
        devicePreference
        control={
          <Switch
            aria-label={gt`Keep last visited thread in Smart view`}
            checked={values.keepLastVisitedInSmartView}
            onCheckedChange={(keepLastVisitedInSmartView) => update({ keepLastVisitedInSmartView })}
          />
        }
      />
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
  );
}

export function ResetCustomPreferences({ onReset }: { readonly onReset: () => void }) {
  return (
    <div className="mt-4 flex justify-end">
      <Button size="sm" variant="outline" onClick={onReset}>
        <T>Reset custom preferences</T>
      </Button>
    </div>
  );
}
