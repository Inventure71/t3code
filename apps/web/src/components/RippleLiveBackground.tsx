import { useSyncExternalStore } from "react";

import { isRippleLiveSelected, subscribeToRippleLive } from "../themeBackground";
import "./rippleLiveBackground.css";

function mountCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  let disposed = false;
  let stop: (() => void) | undefined;
  void import("../rippleLive/background")
    .then(({ startRippleLive }) => {
      if (!disposed) stop = startRippleLive(canvas);
    })
    .catch(() => canvas.removeAttribute("data-painted"));
  return () => {
    disposed = true;
    stop?.();
  };
}

export function RippleLiveBackground() {
  const selected = useSyncExternalStore(subscribeToRippleLive, isRippleLiveSelected);
  if (!selected) return null;
  return (
    <div
      aria-hidden
      data-ripple-live-background=""
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
      <canvas ref={mountCanvas} className="block h-full w-full" />
    </div>
  );
}
