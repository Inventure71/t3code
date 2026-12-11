const bridge = typeof window === "undefined" ? undefined : window.desktopBridge;

export const isCustomMacFrontend =
  bridge?.getClientPlatform?.() === "darwin" &&
  window.location.origin === "t3code://app" &&
  bridge.isCustomFrontend?.() === true;
