export function resolveGroupView(input: {
  readonly collapsed: boolean;
  readonly smart: boolean;
  readonly memberKeys: readonly string[];
  readonly attention: ReadonlyMap<string, { readonly unreadResult: boolean }> | null;
  readonly lastVisitedKey: string | null;
  readonly openKey: string | null;
}) {
  const visibleKeys = new Set<string>();
  let attentionCount = 0;
  let hasUnread = false;
  for (const key of input.memberKeys) {
    const attention = input.attention?.get(key);
    if (attention) attentionCount += 1;
    if (attention?.unreadResult) hasUnread = true;
    if (
      !input.collapsed ||
      (input.smart && (attention || key === input.lastVisitedKey || key === input.openKey))
    ) {
      visibleKeys.add(key);
    }
  }
  return { visibleKeys, attentionCount, hasUnread };
}
