type Battery = EventTarget & { readonly charging: boolean; readonly level: number };
type Power = { pluggedIn: boolean; percent: number | null };
let power: Power | null = null;
const listeners = new Set<() => void>();
let controller: AbortController | undefined;

export const readPower = () => power;

export function subscribePower(listener: () => void) {
  listeners.add(listener);
  if (!controller) {
    controller = new AbortController();
    const { signal } = controller;
    const source = navigator as Navigator & { getBattery?: () => Promise<Battery> };
    void source
      .getBattery?.()
      .then((battery) => {
        if (signal.aborted) return;
        const update = () => {
          const percent = Number.isFinite(battery.level) ? Math.round(battery.level * 100) : null;
          if (power?.pluggedIn === battery.charging && power.percent === percent) return;
          power = { pluggedIn: battery.charging, percent };
          for (const notify of listeners) notify();
        };
        battery.addEventListener("chargingchange", update, { signal });
        battery.addEventListener("levelchange", update, { signal });
        update();
      })
      .catch(() => {
        // A missing power reading must not put a plugged-in Mac into battery saver.
      });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    controller?.abort();
    controller = undefined;
    power = null;
  };
}
