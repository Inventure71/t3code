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
