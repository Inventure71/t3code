import { expect, it } from "vite-plus/test";
import { resolveGroupView } from "./groupVisibility";

const attention = new Map([
  ["mac:unread", { unreadResult: true }],
  ["pc:approval", { unreadResult: false }],
]);
const memberKeys = ["mac:unread", "pc:approval", "pc:read", "mac:other"];
const base = {
  attention,
  memberKeys,
  lastVisitedKey: "pc:read",
  openKey: null,
};

it.each([
  { collapsed: false, smart: false, rows: memberKeys },
  { collapsed: false, smart: true, rows: memberKeys },
  { collapsed: true, smart: false, rows: [] },
  { collapsed: true, smart: true, rows: ["mac:unread", "pc:approval", "pc:read"] },
])("filters visible rows when collapsed=$collapsed and smart=$smart", ({ rows, ...mode }) => {
  const view = resolveGroupView({ ...base, ...mode });
  expect([...view.visibleKeys]).toEqual(rows);
  expect(view.attentionCount).toBe(2);
  expect(view.hasUnread).toBe(true);
});

it("deduplicates attention, open and last visited rows and skips absent members", () => {
  const view = resolveGroupView({
    ...base,
    collapsed: true,
    smart: true,
    lastVisitedKey: "pc:approval",
    openKey: "mac:another-shelf",
  });
  expect([...view.visibleKeys]).toEqual(["mac:unread", "pc:approval"]);
  expect(view.attentionCount).toBe(2);
  const empty = resolveGroupView({
    ...base,
    collapsed: true,
    smart: true,
    attention: new Map(),
    lastVisitedKey: "mac:another-shelf",
    openKey: "mac:other",
  });
  expect([...empty.visibleKeys]).toEqual(["mac:other"]);
  expect(empty.attentionCount).toBe(0);
  expect(empty.hasUnread).toBe(false);
});
