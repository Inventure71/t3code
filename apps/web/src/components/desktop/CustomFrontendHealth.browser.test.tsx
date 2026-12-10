import type { DesktopUpdateState } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { act, render, stubGlobal } from "../../../test/render";
import { toastManager } from "../ui/toast";
import { CustomFrontendHealthStatus, CustomFrontendHealthToast } from "./CustomFrontendHealth";

const frontendVersion = vi.hoisted(() => "0.1.16-nightly.20261210.6030");
vi.mock(import("../../branding"), async (original) => ({
  ...(await original()),
  APP_VERSION: frontendVersion,
}));

it("reports exact desktop version skew and only announces a version pair once", async () => {
  const toast = vi.spyOn(toastManager, "add");
  const listeners = new Set<(state: DesktopUpdateState) => void>();
  const initialState: DesktopUpdateState = {
    enabled: true,
    status: "idle",
    channel: "nightly",
    currentVersion: "0.0.0",
    hostArch: "arm64",
    appArch: "arm64",
    runningUnderArm64Translation: false,
    availableVersion: null,
    downloadedVersion: null,
    releaseNotes: [],
    omittedReleaseCount: 0,
    downloadPercent: null,
    checkedAt: null,
    message: null,
    errorContext: null,
    canRetry: false,
  };
  using _bridge = stubGlobal("desktopBridge", {
    getUpdateState: async () => initialState,
    onUpdateState: (listener: (state: DesktopUpdateState) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  const emit = (state: DesktopUpdateState) =>
    act(() => listeners.forEach((listener) => listener(state)));
  const ui = (
    <>
      <CustomFrontendHealthToast />
      <CustomFrontendHealthStatus />
    </>
  );

  try {
    await using screen = await render(ui);
    await expect.element(screen.getByText("Version unavailable")).toBeVisible();
    expect(toast).not.toHaveBeenCalled();

    const updatedState = { ...initialState, currentVersion: "0.1.16-nightly.20261210.6031" };
    await emit(updatedState);
    await expect.element(screen.getByText("Version mismatch", { exact: true })).toBeVisible();
    await expect.element(screen.getByText(/Frontend .*6030 · Desktop .*6031/)).toBeVisible();
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ type: "warning" }));

    await emit({ ...updatedState, availableVersion: "0.1.16-nightly.20261210.6032" });
    await screen.rerender(null);
    await screen.rerender(ui);
    expect(toast).toHaveBeenCalledOnce();

    await emit({ ...initialState, currentVersion: frontendVersion });
    await expect.element(screen.getByText("Matches Nightly", { exact: true })).toBeVisible();
    expect(toast).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ type: "success" }));
  } finally {
    toast.mockRestore();
    localStorage.removeItem("t3:custom-frontend:last-version-notice");
  }
});
