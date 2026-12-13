import { create } from "zustand";

export const useAgentMap = create(() => ({ open: false }));

export function openAgentMap() {
  useAgentMap.setState({ open: true });
}
