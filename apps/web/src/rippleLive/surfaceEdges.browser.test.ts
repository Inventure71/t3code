import { expect, it, vi } from "vite-plus/test";

import { createSurfaceEdges } from "./surfaceEdges";
import { createRippleGrid } from "./grid";

it.each(["data-user-message-bubble", "data-ripple-preview"])(
  "moves a cached %s with the scroll position and refreshes reflowed edges",
  async (attribute) => {
    const workspace = document.createElement("div");
    workspace.style.cssText = "position:fixed;inset:0 auto auto 0;width:320px;height:220px";
    workspace.innerHTML = `
    <div data-assistant-citation-viewport>
      <div class="messages-timeline-scroll" style="height:220px;overflow:auto;position:relative">
        <div style="height:650px">
          <div ${attribute} style="position:absolute;top:110px;left:92px;width:80px;height:40px"></div>
        </div>
      </div>
    </div>
  `;
    document.body.append(workspace);
    const edges = createSurfaceEdges(workspace, () => {});
    try {
      const scroller = workspace.querySelector<HTMLElement>(".messages-timeline-scroll")!;
      const bubble = workspace.querySelector<HTMLElement>(`[${attribute}]`)!;
      using rect = vi.spyOn(bubble, "getBoundingClientRect");
      const bounds = workspace.getBoundingClientRect();
      const grid = createRippleGrid(320, 220);
      const at = (y: number) => Math.floor(y / grid.cellHeight) * grid.columns + 16;
      expect(edges.sample(bounds, grid, true)?.[at(130)]).toBe(1);

      scroller.scrollTop = 44;
      scroller.dispatchEvent(new Event("scroll"));
      const scrolled = edges.sample(bounds, grid, true);
      expect(scrolled?.[at(86)]).toBe(1);
      expect(scrolled?.[at(130)]).toBe(0);
      expect(rect).toHaveBeenCalledTimes(1);

      bubble.style.top = "166px";
      await Promise.resolve();
      const reflowed = edges.sample(bounds, grid, true);
      expect(reflowed?.[at(86)]).toBe(0);
      expect(reflowed?.[at(142)]).toBe(1);
      expect(rect).toHaveBeenCalledTimes(2);
    } finally {
      edges.dispose();
      workspace.remove();
    }
  },
);

it("holds fixed cards still while the timeline scrolls and reports the docked panel edge", async () => {
  const workspace = document.createElement("div");
  workspace.style.cssText = "position:fixed;inset:0 auto auto 0;width:400px;height:220px";
  workspace.innerHTML = `
    <div data-assistant-citation-viewport>
      <div class="messages-timeline-scroll" style="height:220px;width:300px;overflow:auto">
        <div style="height:650px"></div>
      </div>
    </div>
    <div data-chat-composer-main-surface style="position:absolute;left:40px;top:150px;width:200px;height:50px"></div>
    <div data-preview-panel-mode="inline" style="position:absolute;left:300px;top:0;width:100px;height:220px"></div>
  `;
  document.body.append(workspace);
  const onPanelChange = vi.fn();
  const edges = createSurfaceEdges(workspace, onPanelChange);
  try {
    expect(edges.panelEdge()).toBe(300);
    const bounds = new DOMRect(0, 0, 300, 220);
    const grid = createRippleGrid(300, 220);
    const at = (x: number, y: number) =>
      Math.floor(y / grid.cellHeight) * grid.columns + Math.floor(x / grid.cellWidth);
    expect(edges.sample(bounds, grid, true)?.[at(140, 175)]).toBe(1);

    const scroller = workspace.querySelector<HTMLElement>(".messages-timeline-scroll")!;
    scroller.scrollTop = 60;
    scroller.dispatchEvent(new Event("scroll"));
    expect(edges.sample(bounds, grid, true)?.[at(140, 175)]).toBe(1);

    workspace.querySelector<HTMLElement>("[data-preview-panel-mode]")!.style.width = "0px";
    await expect.poll(() => onPanelChange.mock.calls.length).toBeGreaterThan(0);
    expect(edges.panelEdge()).toBeUndefined();
  } finally {
    edges.dispose();
    workspace.remove();
  }
});

it("measures newly visible paragraphs after scrolling or resuming a tall reply", async () => {
  const workspace = document.createElement("div");
  workspace.style.cssText = "position:fixed;inset:0 auto auto 0;width:400px;height:220px";
  workspace.innerHTML = `
    <div data-assistant-citation-viewport>
      <div class="messages-timeline-scroll" style="height:220px;overflow:auto">
        <div data-message-role="assistant">
          <div data-thread-find-text style="font:16px/22px monospace">
            ${'<p style="margin:0">short</p>'.repeat(100)}
            <p style="margin:0">a much wider last paragraph</p>
          </div>
        </div>
      </div>
    </div>`;
  document.body.append(workspace);
  const edges = createSurfaceEdges(workspace, () => {});
  try {
    const bounds = workspace.getBoundingClientRect();
    const grid = createRippleGrid(400, 220);
    const scroller = workspace.querySelector<HTMLElement>(".messages-timeline-scroll")!;
    const bottom = () => edges.sample(bounds, grid, true)?.[18 * grid.columns + 15];
    using ranges = vi.spyOn(Range.prototype, "getClientRects");
    expect(bottom()).toBe(0);
    expect(ranges.mock.calls.length).toBeLessThan(100);
    scroller.scrollTop = scroller.scrollHeight;
    scroller.dispatchEvent(new Event("scroll"));
    expect(bottom()).toBe(1);
    edges.suspend();
    workspace.querySelector("p:last-child")!.textContent = "short";
    await Promise.resolve();
    edges.resume();
    expect(bottom()).toBe(0);
    const message = workspace.querySelector<HTMLElement>("[data-thread-find-text]")!;
    message.style.backgroundColor = "#211f2a";
    await Promise.resolve();
    ranges.mockClear();
    expect(bottom()).toBe(1);
    expect(ranges).not.toHaveBeenCalled();
  } finally {
    edges.dispose();
    workspace.remove();
  }
});

it("tracks growing replies and tall clipped cards throughout a virtualized lane", async () => {
  const workspace = document.createElement("div");
  workspace.style.cssText = "position:fixed;inset:0 auto auto 0;width:640px;height:396px";
  workspace.innerHTML = `
    <div data-assistant-citation-viewport>
      <div class="messages-timeline-scroll" style="position:relative;height:330px;overflow:auto">
        <div data-message-role="assistant">
          <div data-thread-find-text style="width:460px;font:16px/22px monospace">short reply</div>
        </div>
        ${'<div data-user-message-bubble style="position:absolute;top:-50px;height:40px;width:90px"></div>'.repeat(70)}
        <div data-ripple-preview style="margin-left:100px;margin-top:30px;width:190px;height:1060px"></div>
      </div>
    </div>`;
  document.body.append(workspace);
  const edges = createSurfaceEdges(workspace, () => {});
  try {
    const bounds = workspace.getBoundingClientRect();
    const grid = createRippleGrid(640, 396);
    const scroller = workspace.querySelector<HTMLElement>(".messages-timeline-scroll")!;
    const text = workspace.querySelector("[data-thread-find-text]")!;
    using rect = vi.spyOn(text, "getBoundingClientRect");
    edges.panelEdge();
    edges.sample(bounds, grid, false);
    expect(rect).not.toHaveBeenCalled();
    const hit = (x: number, y: number) =>
      edges.sample(bounds, grid, true)?.[
        Math.floor(y / grid.cellHeight) * grid.columns + Math.floor(x / grid.cellWidth)
      ];
    expect(hit(28, 12)).toBe(1);
    expect(hit(310, 12)).toBe(0);
    expect(hit(135, 85)).toBe(1);
    text.firstChild!.textContent = "streaming ".repeat(18);
    await Promise.resolve();
    expect(hit(310, 12)).toBe(1);
    expect(hit(135, 114)).toBe(0);
    expect(hit(135, 187)).toBe(1);
    scroller.scrollTop = 500;
    scroller.dispatchEvent(new Event("scroll"));
    expect(hit(135, 12)).toBe(1);
    expect(hit(135, 320)).toBe(1);
    expect(hit(135, 352)).toBe(0);
    expect(hit(310, 132)).toBe(0);
    expect(rect).toHaveBeenCalledTimes(2);
  } finally {
    edges.dispose();
    workspace.remove();
  }
});
