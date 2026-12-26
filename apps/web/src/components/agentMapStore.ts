import { blockDuringLockdown } from "../customFocus";
import { create } from "zustand";

export const useAgentMap = create(() => ({ open: false }));

export function openAgentMap() {
  if (blockDuringLockdown()) return;
  useAgentMap.setState({ open: true });
}
