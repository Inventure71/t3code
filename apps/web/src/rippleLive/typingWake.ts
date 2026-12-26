const EDITOR = "[data-composer-rich-text]";
const COMPOSER = "[data-chat-composer-main-surface]";
/** Clearance above the composer so the pulse lands in open space, not inside the card. */
const EDGE_GAP = 10;
const MIN_PULSE_MS = 250;
const TYPING_DECAY_MS = 350;

export function createTypingWake(workspace: HTMLElement) {
  const events = new AbortController();
  const options = { capture: true, passive: true, signal: events.signal };
  let pendingEditor: Element | null = null;
  let lastEdit = -Infinity;
  let lastPulse = -Infinity;
  let pressure = 0;

  function record(event: Event) {
    if (!(event.target instanceof Element)) return;
    const target = event.target.closest(EDITOR);
    if (!target) return;
    const now = performance.now();
    pressure = Math.min(1, pressure * Math.exp((lastEdit - now) / TYPING_DECAY_MS) + 0.26);
    pendingEditor = target;
    lastEdit = now;
  }

  workspace.addEventListener(
    "input",
    (event) => {
      if (!(event instanceof InputEvent) || event.isComposing) return;
      switch (event.inputType) {
        case "insertText":
        case "insertLineBreak":
        case "insertParagraph":
        case "deleteContentBackward":
        case "deleteContentForward":
          record(event);
      }
    },
    options,
  );
  workspace.addEventListener("compositionend", record, options);

  return {
    sample() {
      const now = performance.now();
      if (!pendingEditor || now - lastPulse < MIN_PULSE_MS) return;
      const target = pendingEditor;
      pendingEditor = null;
      if (now - lastEdit > MIN_PULSE_MS) return;
      if (!workspace.contains(target) || document.activeElement !== target) return;

      const box = target.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;
      const selection = document.getSelection();
      const caret =
        selection?.isCollapsed && selection.anchorNode && target.contains(selection.anchorNode)
          ? selection.getRangeAt(0).getBoundingClientRect()
          : undefined;
      // The composer is a solid surface, so keystrokes reach the scene from its top edge.
      const card = target.closest(COMPOSER)?.getBoundingClientRect() ?? box;
      lastPulse = now;
      return {
        x: caret?.height ? Math.max(card.left, Math.min(card.right, caret.left)) : box.left + 12,
        y: card.top - EDGE_GAP,
        strength: 0.37 + 0.52 * pressure * Math.exp((lastEdit - now) / TYPING_DECAY_MS),
      };
    },
    dispose() {
      events.abort();
    },
  };
}
