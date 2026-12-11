import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { CSSProperties } from "react";
import { PROJECT_ICON_COLORS } from "../../projectIconColors";

type ThreadGroupAccent = CSSProperties & { readonly "--thread-group": string };

const palette = PROJECT_ICON_COLORS.map(({ value }) => value).filter((value) => value !== "gray");

function colorSeed(id: string) {
  let hash = 0x811c9dc5;
  for (const character of id) hash = Math.imul(hash ^ character.charCodeAt(0), 0x01000193);
  return hash >>> 0;
}

export function sidebarThreadGroupAccents(
  threads: readonly Pick<EnvironmentThreadShell, "group">[],
) {
  const groupIds = new Set<string>();
  for (const { group } of threads) {
    if (group) groupIds.add(group.id);
  }

  const accents = new Map<string, ThreadGroupAccent>();
  const used = new Set<(typeof palette)[number]>();
  // Allocate from the full list in ID order so search, shelf moves, and renames keep the same colors.
  for (const id of [...groupIds].sort()) {
    const start = colorSeed(id) % palette.length;
    const color = [...palette.slice(start), ...palette.slice(0, start)].find(
      (candidate) => !used.has(candidate),
    );
    if (color) {
      used.add(color);
      accents.set(id, {
        "--thread-group": `light-dark(color-mix(in oklab, var(--color-${color}-600) 84%, black), var(--color-${color}-400))`,
      });
    } else {
      const hue = (accents.size * 137.507764) % 360;
      accents.set(id, {
        "--thread-group": `light-dark(oklch(49% 0.14 ${hue}), oklch(78% 0.12 ${hue}))`,
      });
    }
  }
  return accents;
}
