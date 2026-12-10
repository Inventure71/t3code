import { msg, useGT, useMessages } from "gt-react";
import { CheckIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect } from "react";

import { APP_VERSION } from "../../branding";
import { useDesktopUpdateState } from "../../state/desktopUpdate";
import { Badge } from "../ui/badge";
import { toastManager } from "../ui/toast";

const STORAGE_KEY = "t3:custom-frontend:last-version-notice";
const MATCHED_TITLE = msg("Custom frontend matches this Nightly");
const MISMATCHED_TITLE = msg("Custom frontend version mismatch");

let lastNotifiedPair: string | null = null;

function getVersionStatus(desktopVersion: string | undefined) {
  if (!desktopVersion || desktopVersion === "0.0.0" || APP_VERSION === "0.0.0") return null;
  return { desktopVersion, matches: APP_VERSION === desktopVersion };
}

function recordVersionNotice(desktopVersion: string): boolean {
  const pair = JSON.stringify([APP_VERSION, desktopVersion]);
  if (lastNotifiedPair === pair) return false;
  lastNotifiedPair = pair;
  try {
    if (window.localStorage.getItem(STORAGE_KEY) === pair) return false;
    window.localStorage.setItem(STORAGE_KEY, pair);
  } catch {
    // Keep deduping within this window when storage is unavailable.
  }
  return true;
}

export function CustomFrontendHealthToast() {
  const desktopVersion = useDesktopUpdateState()?.currentVersion;
  const gt = useGT();
  const messages = useMessages();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Synchronize the imperative toast and its saved dismissal key with the native desktop version.
  useEffect(() => {
    const status = getVersionStatus(desktopVersion);
    if (!status || !recordVersionNotice(status.desktopVersion)) return;
    if (status.matches) {
      toastManager.add({ type: "success", title: messages(MATCHED_TITLE) });
      return;
    }
    toastManager.add({
      type: "warning",
      title: messages(MISMATCHED_TITLE),
      description: gt`Some Nightly features may be missing. See Settings → Custom for both versions.`,
    });
  }, [desktopVersion, gt, messages]);

  return null;
}

export function CustomFrontendHealthStatus() {
  const status = getVersionStatus(useDesktopUpdateState()?.currentVersion);
  const gt = useGT();

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-border px-3 py-2">
      <div className="min-w-0">
        <p className="text-sm font-medium">{gt`Custom frontend`}</p>
        {status ? (
          <p className="text-xs wrap-anywhere text-muted-foreground">
            {status.matches
              ? status.desktopVersion
              : gt`Frontend ${{ frontend: APP_VERSION }} · Desktop ${{ desktop: status.desktopVersion }}`}
          </p>
        ) : null}
      </div>
      {!status ? (
        <Badge variant="secondary">{gt`Version unavailable`}</Badge>
      ) : status.matches ? (
        <Badge variant="success">
          <CheckIcon aria-hidden="true" />
          {gt`Matches Nightly`}
        </Badge>
      ) : (
        <Badge variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          {gt`Version mismatch`}
        </Badge>
      )}
    </div>
  );
}
