import type { DesktopBridge } from "@t3tools/contracts/ipc";

export function desktopFeatures(
  origin: string,
  bridge: Pick<DesktopBridge, "getClientPlatform" | "isCustomFrontend"> | undefined,
  portable: boolean,
) {
  const platform = bridge?.getClientPlatform?.();
  const custom =
    origin === "t3code://app" &&
    (platform === "darwin" || platform === "win32" || platform === "linux") &&
    bridge?.isCustomFrontend?.() === true;
  return { custom, gloss: custom && platform === "darwin" && !portable };
}

const desktop = typeof window === "undefined" ? undefined : window;
export const desktopCapabilities = desktopFeatures(
  desktop?.location?.origin ?? "",
  desktop?.desktopBridge,
  import.meta.env.MODE === "portable",
);

export const isCustomDesktopFrontend = desktopCapabilities.custom;
