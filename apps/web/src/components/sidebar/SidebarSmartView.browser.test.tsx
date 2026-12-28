import { createMemoryHistory } from "@tanstack/react-router";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EventId, ProjectId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests, updateClientSettings } from "~/hooks/useSettings";
import { useComposerDraftStore } from "~/composerDraftStore";
import { usePromptStashStore } from "~/promptStashStore";
import { getRouter } from "~/router";
import { applyThemeCss } from "~/themeCss";
import {
  ENVIRONMENT_ID,
  dispatchedCommands,
  installFakeEnvironment,
  pushThreadEvent,
  rejectPendingCommand,
  threadWithHistory,
  updateFakeThreadShell,
  type FakeDriver,
  type FakeThread,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";
import { render } from "../../../test/render";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- Enables the private Mac frontend options in the browser fixture.
vi.mock("~/customDesktopFrontend", () => ({
  isCustomDesktopFrontend: true,
  desktopCapabilities: { custom: true, gloss: true },
}));
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- Provides an in-memory connection to exercise real sidebar interactions.
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

it("remembers Smart view separately from expansion and keeps the last intentionally opened member", async () => {
  const group = { id: "release-team", name: "Release team" };
  const workingGroup = { id: "build-team", name: "Build team" };
  const otherProject = ProjectId.make("other-project");
  const home = threadWithHistory("home", 1);
  const review = threadWithHistory("review", 2);
  const blocked = threadWithHistory("blocked", 1);
  const routine = threadWithHistory("routine", 1);
  const running = threadWithHistory("running", 1);
  const peer = threadWithHistory("peer", 1);
  const completion = DateTime.makeUnsafe("2026-03-17T20:12:28.000Z");
  const visited = DateTime.makeUnsafe("2026-03-17T19:12:28.000Z");
  const fixtures: FakeThread[] = [
    { ...home, shell: { projectId: otherProject } },
    { ...review, shell: { group, latestRunCompletedAt: completion, lastVisitedAt: visited } },
    { ...blocked, shell: { group } },
    { ...routine, shell: { group, projectId: otherProject } },
    { ...peer, shell: { group: workingGroup } },
    {
      ...running,
      shell: {
        group: workingGroup,
        projectId: otherProject,
        status: "running",
        activityRunStatus: "running",
        activeRunId: running.runs[0]!.id,
      },
    },
  ];
  using _environment = installFakeEnvironment(fixtures, {
    extraProjects: [{ id: otherProject, title: "Other project" }],
    acceptCommands: true,
    settings: { threadGroupsEnabled: true },
  });
  const storageKeys = [
    "t3code:sidebar:collapsed-groups",
    "t3code:sidebar:group-smart-view",
    "t3code:custom-frontend-preferences",
  ];
  for (const key of storageKeys) localStorage.removeItem(key);
  localStorage.setItem(storageKeys[2]!, JSON.stringify({ workingInsideGroups: false }));
  using _storage = {
    [Symbol.dispose]: () => {
      for (const key of storageKeys) localStorage.removeItem(key);
    },
  };
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    sidebarWorkingShelfEnabled: true,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const path = (id: string) => `/${ENVIRONMENT_ID}/${id}`;
  const router = getRouter(createMemoryHistory({ initialEntries: [path(home.id)] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  const row = (thread: FakeThread) =>
    page.getByRole("button", { name: new RegExp(`^${thread.title}`) });
  const release = () =>
    page.getByRole("button", { name: /^(Expand|Collapse) group Release team$/ });
  const smart = () => page.getByRole("button", { name: "Smart view for Release team" });
  const shelfHeader = page.getByRole("button", { name: "Smart view for Build team", exact: true });
  const projected = () => document.querySelector('[data-sidebar-row="group:working:build-team"]');
  if (!projected()) await page.getByRole("button", { name: /^Working/ }).click();
  await expect.element(shelfHeader).toHaveLength(2);
  await expect
    .element(row(running))
    .toHaveAttribute("data-sidebar-parent", "group:working:build-team");
  await expect.element(row(peer)).toHaveAttribute("data-sidebar-parent", "group:active:build-team");

  const buildChevron = () =>
    page.getByRole("button", { name: /^(Expand|Collapse) group Build team$/ });
  await expect
    .element(page.getByRole("button", { name: "Group actions for Build team" }))
    .toHaveLength(2);
  await buildChevron().last().click();
  await expect.element(buildChevron().first()).toHaveAttribute("aria-expanded", "true");
  await expect.element(buildChevron().last()).toHaveAttribute("aria-expanded", "false");
  await expect.element(row(running)).not.toBeInTheDocument();
  await expect.element(row(peer)).toBeVisible();
  await buildChevron().first().click();
  await buildChevron().last().click();
  await expect.element(buildChevron().first()).toHaveAttribute("aria-expanded", "false");
  // No group visit has been recorded on this device. Use the existing thread visit.
  await expect.element(row(peer)).toBeVisible();
  await expect.element(buildChevron().last()).toHaveAttribute("aria-expanded", "true");
  await expect.element(row(running)).toBeVisible();

  await expect.element(page.getByRole("button", { name: /^Now for You/ })).not.toBeInTheDocument();
  await expect.element(release()).toHaveAttribute("aria-expanded", "true");
  await expect.element(smart()).toHaveAttribute("aria-pressed", "true");
  await expect.element(smart()).toHaveAccessibleDescription("1 to see");
  const unreadOutline = () => smart().element().closest("[data-unread-results]");
  expect(unreadOutline()).not.toBeNull();
  await expect.element(row(routine)).toBeVisible();

  await release().click();
  await expect.element(release()).toHaveAttribute("aria-expanded", "false");
  await expect.element(row(routine)).not.toBeInTheDocument();
  await expect.element(row(review)).toBeVisible();
  smart().element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(release()).toHaveAttribute("aria-expanded", "false");
  await expect.element(smart()).toHaveAttribute("aria-pressed", "false");
  await expect.element(row(review)).not.toBeInTheDocument();
  expect(unreadOutline()).not.toBeNull();

  release().element().focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(row(routine)).toBeVisible();
  await expect.element(smart()).toHaveAttribute("aria-pressed", "false");
  await smart().click();
  await expect.element(release()).toHaveAttribute("aria-expanded", "true");
  await expect.element(row(routine)).toBeVisible();
  await release().click();

  await row(review).click();
  await expect.element(page.getByRole("heading", { name: review.title })).toBeVisible();
  await updateFakeThreadShell(review.id, { lastVisitedAt: completion });
  const homeRoute = {
    to: "/$environmentId/$threadId" as const,
    params: { environmentId: ENVIRONMENT_ID, threadId: home.id },
  };
  await router.navigate(homeRoute);
  await expect.element(smart()).toHaveAttribute("aria-pressed", "true");
  await expect.element(smart()).not.toHaveAttribute("aria-description");
  await expect.element(release()).toHaveAttribute("aria-expanded", "false");
  expect(unreadOutline()).toBeNull();
  await expect.element(row(review)).toHaveLength(1);

  await router.navigate({
    ...homeRoute,
    params: { environmentId: ENVIRONMENT_ID, threadId: routine.id },
  });
  await expect.element(row(routine)).toBeVisible();
  await router.navigate(homeRoute);
  await expect.element(row(routine)).not.toBeInTheDocument();
  await expect.element(row(review)).toBeVisible();

  const requestId = RuntimeRequestId.make("approval-1");
  await updateFakeThreadShell(blocked.id, {
    pendingRuntimeRequest: { id: requestId, kind: "command", createdAt: completion },
  });
  await expect.element(smart()).toHaveAccessibleDescription("1 to see");
  await expect.element(row(blocked)).toBeVisible();
  await row(blocked).hover();
  const blockedSnooze = row(blocked).getByRole("button", { name: "Snooze thread" });
  await expect.element(blockedSnooze).toBeDisabled();
  await expect
    .element(blockedSnooze)
    .toHaveAccessibleDescription(
      "Snooze is unavailable while this thread is starting or has a pending request.",
    );
  await vi.waitFor(() => {
    expect(getComputedStyle(blockedSnooze.element().parentElement!).opacity).toBe("1");
  });
  await expect.element(row(review)).toHaveLength(1);
  expect(unreadOutline()).toBeNull();
  row(blocked).element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("heading", { name: blocked.title })).toBeVisible();
  await updateFakeThreadShell(blocked.id, { lastVisitedAt: completion });
  await router.navigate(homeRoute);
  await expect.element(smart()).toHaveAccessibleDescription("1 to see");
  await expect.element(row(blocked)).toHaveLength(1);
  await expect.element(row(review)).not.toBeInTheDocument();

  await router.navigate({ to: "/settings/custom" });
  await page.getByRole("tab", { name: "Sidebar & Composer", exact: true }).click();
  await page.getByRole("switch", { name: "Keep last visited thread in Smart view" }).click();
  await router.navigate(homeRoute);
  await expect.element(row(blocked)).toBeVisible();
  await updateFakeThreadShell(blocked.id, { pendingRuntimeRequest: null });
  await expect.element(row(blocked)).not.toBeInTheDocument();
  await expect.element(smart()).toHaveAttribute("aria-pressed", "true");
  await expect.element(release()).toHaveAttribute("aria-expanded", "false");

  await smart().click();
  expect(
    JSON.parse(localStorage.getItem("t3code:sidebar:group-smart-view") ?? "{}")[group.id],
  ).toMatchObject({ enabled: false });
  await router.navigate({ to: "/settings/custom" });
  await router.navigate(homeRoute);
  await expect.element(smart()).toHaveAttribute("aria-pressed", "false");
  await expect.element(release()).toHaveAttribute("aria-expanded", "false");
  await smart().click();

  await updateFakeThreadShell(routine.id, { latestRunCompletedAt: completion });
  await expect.element(smart()).toHaveAccessibleDescription("1 to see");
  await expect.element(row(routine)).toBeVisible();
});

it("keeps runs inside their groups and surfaces the next idle conversation in Smart view", async () => {
  const group = { id: "inbox-only", name: "Inbox group" };
  const home = threadWithHistory("inbox visit home", 1);
  const first = threadWithHistory("inbox visit first", 1);
  const later = threadWithHistory("inbox visit later", 1);
  const running = threadWithHistory("inbox visit working", 1);
  const snoozed = threadWithHistory("inbox visit snoozed", 1);
  const settled = threadWithHistory("inbox visit settled", 1);
  const parkedAt = DateTime.makeUnsafe("2026-03-17T19:12:28.000Z");
  const wakeAt = DateTime.makeUnsafe("2099-12-01T10:00:00.000Z");
  const groupStorage = "t3code:sidebar:group-smart-view";
  const collapsedStorage = "t3code:sidebar:collapsed-groups";
  const customStorage = "t3code:custom-frontend-preferences";
  const workingStorage = "t3code:sidebar:working-expanded";
  localStorage.removeItem(groupStorage);
  localStorage.removeItem(collapsedStorage);
  localStorage.removeItem(customStorage);
  localStorage.removeItem(workingStorage);
  using _storage = {
    [Symbol.dispose]: () => {
      localStorage.removeItem(groupStorage);
      localStorage.removeItem(collapsedStorage);
      localStorage.removeItem(customStorage);
      localStorage.removeItem(workingStorage);
    },
  };
  using _environment = installFakeEnvironment(
    [
      home,
      { ...first, shell: { group } },
      { ...later, shell: { group } },
      {
        ...running,
        shell: {
          group,
          status: "running",
          activityRunStatus: "running",
          activeRunId: running.runs[0]!.id,
        },
      },
      { ...snoozed, shell: { group, snoozedAt: parkedAt, snoozedUntil: wakeAt } },
      { ...settled, shell: { group, settledAt: parkedAt, settledOverride: "settled" } },
    ],
    { settings: { threadGroupsEnabled: true } },
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    sidebarWorkingShelfEnabled: true,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${home.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  for (const shelf of ["Snoozed", "Settled"]) {
    const toggle = page.getByRole("button", { name: new RegExp(`^${shelf} \\d+$`) });
    await expect.element(toggle).toBeVisible();
    if (toggle.element().getAttribute("aria-expanded") !== "true") await toggle.click();
  }
  const row = (thread: FakeThread) =>
    page.getByRole("button", { name: new RegExp(`^${thread.title}`) });
  const divider = () =>
    document.querySelector('[data-group-working-divider="group:active:inbox-only"]:not([inert])');
  const workingToggle = page.getByRole("button", { name: "Working 1", exact: true });
  await expect.element(workingToggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(row(running)).not.toBeInTheDocument();
  await expect.element(row(first)).toBeVisible();
  await workingToggle.click();
  await expect.element(workingToggle).toHaveAttribute("aria-expanded", "true");
  await expect
    .element(row(running))
    .toHaveAttribute("data-sidebar-parent", "group:active:inbox-only");
  expect(divider()?.textContent).toBe("");
  expect(getComputedStyle(divider()!).borderTopStyle).toBe("dotted");
  expect(divider()?.getBoundingClientRect().height).toBe(1);
  expect(divider()?.nextElementSibling?.contains(row(running).element())).toBe(true);
  for (const thread of [first, later, running, snoozed, settled]) {
    await row(thread).click();
    await expect.element(page.getByRole("heading", { name: thread.title })).toBeVisible();
  }
  await row(later).click();
  const groupToggle = (shelf: string) =>
    document.querySelector<HTMLButtonElement>(`[data-sidebar-row="group:${shelf}:${group.id}"]`)!;
  await userEvent.click(groupToggle("active"));
  await expect.element(row(later)).toBeVisible();
  await expect.element(row(first)).not.toBeInTheDocument();
  await expect.element(row(running)).toBeVisible();
  const activeSmartToggle = () =>
    document.querySelector<HTMLButtonElement>(
      '[data-sidebar-action-for="group:active:inbox-only"]',
    )!;
  await userEvent.click(activeSmartToggle());
  await expect.element(row(later)).not.toBeInTheDocument();
  await expect.element(row(running)).toBeVisible();
  await row(running).click();
  await expect.element(page.getByRole("heading", { name: running.title })).toBeVisible();
  expect(groupToggle("active").getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(activeSmartToggle());
  await row(later).click();
  await workingToggle.click();
  await expect.element(row(running)).not.toBeInTheDocument();
  await expect.element(row(later)).toBeVisible();
  expect(groupToggle("active").getAttribute("aria-expanded")).toBe("false");
  const started = {
    status: "running" as const,
    activityRunStatus: "running" as const,
    activeRunId: later.runs[0]!.id,
    activityRunStartedAt: parkedAt,
  };
  const completed = {
    status: "completed" as const,
    activityRunStatus: null,
    activeRunId: null,
    activityRunStartedAt: null,
  };
  await updateFakeThreadShell(later.id, started);
  await expect.element(row(later)).not.toBeInTheDocument();
  await expect.element(page.getByRole("heading", { name: later.title })).toBeVisible();
  await expect.element(row(first)).toBeVisible();
  expect(divider()).toBeNull();
  await updateFakeThreadShell(later.id, {
    ...started,
    pendingRuntimeRequest: {
      id: RuntimeRequestId.make("inbox-busy-approval"),
      kind: "command",
      createdAt: parkedAt,
    },
  });
  await expect.element(row(later)).toBeVisible();
  await row(home).click();
  await updateFakeThreadShell(later.id, { ...completed, pendingRuntimeRequest: null });
  await expect.element(row(later)).toBeVisible();
  await expect.element(row(first)).not.toBeInTheDocument();
  await updateFakeThreadShell(later.id, started);
  await row(first).click();
  await expect.element(page.getByRole("heading", { name: first.title })).toBeVisible();
  await updateFakeThreadShell(later.id, completed);
  await expect.element(row(first)).toBeVisible();
  await expect.element(row(later)).not.toBeInTheDocument();
  for (const [shelf, thread] of [
    ["snoozed", snoozed],
    ["settled", settled],
  ] as const) {
    expect(groupToggle(shelf).getAttribute("aria-expanded")).toBe("true");
    await expect.element(row(thread)).toBeVisible();
    await userEvent.click(groupToggle(shelf));
    await expect.element(row(thread)).not.toBeInTheDocument();
    expect(groupToggle("active").getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(groupToggle(shelf));
  }

  await userEvent.click(groupToggle("snoozed"));
  expect(JSON.parse(localStorage.getItem(collapsedStorage)!)).toEqual([
    `group:active:${group.id}`,
    `group:snoozed:${group.id}`,
  ]);
  await row(home).click();
  await updateFakeThreadShell(first.id, { snoozedAt: parkedAt, snoozedUntil: wakeAt });
  await expect.element(row(first)).not.toBeInTheDocument();
  await expect.element(row(later)).toBeVisible();
});

it.each(["default", "legacy Ripple theme"])(
  "aligns and tints rows across shelves with %s",
  async (theme) => {
    const runningGroup = {
      id: "running-group",
      name: "Running group",
      icon: { kind: "lucide", name: "folder", color: "blue" },
    } as const;
    const snoozedGroup = { id: "snoozed-group", name: "Snoozed group" };
    const home = threadWithHistory("plain active", 1);
    const work = threadWithHistory("grouped working", 1);
    const looseWork = threadWithHistory("standalone working", 1);
    const asleep = threadWithHistory("grouped snoozed", 1);
    const looseAsleep = threadWithHistory("standalone snoozed", 1);
    const done = threadWithHistory("settled", 1);
    const pinned = threadWithHistory("pinned", 1);
    const peer = threadWithHistory("home group member", 1);
    const woke = threadWithHistory("a long title after the snooze ends", 1);
    const snoozedAt = DateTime.makeUnsafe("2026-03-17T19:12:28.000Z");
    const wakeAt = DateTime.makeUnsafe("2099-12-01T10:00:00.000Z");
    const activityRunStartedAt = DateTime.makeUnsafe("2026-03-17T19:10:28.000Z");
    const preferenceKey = "t3code:custom-frontend-preferences";
    const widthKey = "chat_thread_sidebar_width";
    localStorage.removeItem(preferenceKey);
    localStorage.setItem(widthKey, "208");
    using _preferences = {
      [Symbol.dispose]: () => {
        localStorage.removeItem(preferenceKey);
        localStorage.removeItem(widthKey);
      },
    };
    using _environment = installFakeEnvironment(
      [
        home,
        {
          ...work,
          shell: {
            group: runningGroup,
            status: "running",
            activityRunStatus: "running",
            activityRunStartedAt,
            activeRunId: work.runs[0]!.id,
          },
        },
        {
          ...looseWork,
          shell: {
            status: "running",
            activityRunStatus: "running",
            activityRunStartedAt,
            blockedOnThreadWait: true,
            activeRunId: looseWork.runs[0]!.id,
          },
        },
        { ...asleep, shell: { group: snoozedGroup, snoozedAt, snoozedUntil: wakeAt } },
        { ...looseAsleep, shell: { snoozedAt, snoozedUntil: wakeAt } },
        { ...done, shell: { settledOverride: "settled", settledAt: snoozedAt } },
        { ...pinned, shell: { pinnedAt: snoozedAt } },
        { ...woke, woke: true, shell: { group: runningGroup } },
        {
          ...peer,
          shell: { group: runningGroup },
          pullRequests: [
            {
              host: "github.com",
              repository: "test/threads",
              number: 42,
              url: "https://github.com/test/threads/pull/42",
              source: "manual",
              linkedAt: DateTime.formatIso(snoozedAt),
              snapshot: null,
              stack: null,
            },
          ],
        },
      ],
      { settings: { threadGroupsEnabled: true } },
    );
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      sidebarThreadGroupTint: true,
      sidebarWorkingShelfEnabled: true,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    await page.viewport(1400, 900);
    const router = getRouter(
      createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${home.id}`] }),
    );
    await router.load();
    await using _app = await render(<AppRoot router={router} />, { router: false });
    using _theme = { [Symbol.dispose]: () => applyThemeCss(undefined) };
    if (theme === "legacy Ripple theme") {
      applyThemeCss(`
      [data-slot="sidebar-inner"] [data-thread-item] [data-sidebar-row]:not([aria-current="page"]) {
        box-shadow: inset 2px 0 color-mix(in srgb, var(--ripple-project-accent, gray) 40%, transparent);
      }
      [data-slot="sidebar-inner"] [data-thread-item] [data-sidebar-row][aria-current="page"] {
        background-image: linear-gradient(90deg, var(--ripple-project-accent, gray), transparent 85%);
      }
      [data-slot="sidebar-inner"] [data-testid="sidebar-row-outline"] {
        flex-flow: row wrap;
        justify-content: flex-start;
        align-items: center;
        padding: 0.5rem 0.625rem;
      }
      [data-slot="sidebar-inner"] [data-testid="sidebar-row-outline"] > div:first-child,
      [data-slot="sidebar-inner"] [data-testid="sidebar-row-outline"] > div:nth-child(2)[class~="mt-0.5"] {
        display: contents;
      }
      [data-slot="sidebar-inner"] [data-testid="sidebar-row-outline"] > div:first-child > :is(span, svg, img)[class~="size-4"][class~="shrink-0"] {
        order: 2;
      }
      [data-slot="sidebar-inner"] [data-testid="sidebar-row-outline"][data-sidebar-parent^="group:"] {
        background-color: color-mix(in srgb, gray 6%, transparent);
      }
      [data-slot="sidebar-inner"] [data-testid="sidebar-row-outline"][data-sidebar-parent^="group:"][aria-current="page"] {
        background-color: color-mix(in srgb, gray 25%, transparent);
      }
    `);
    }

    for (const shelf of ["Working", "Snoozed", "Settled"]) {
      const toggle = page.getByRole("button", { name: new RegExp(`^${shelf} \\d+$`) });
      await expect.element(toggle).toBeVisible();
      if (toggle.element().getAttribute("aria-expanded") !== "true") await toggle.click();
    }
    await expect
      .element(page.getByRole("button", { name: "Working 2", exact: true }))
      .toBeVisible();

    const trailingInsets: number[] = [];
    for (const [thread, actionName] of [
      [home, "Settle thread"],
      [pinned, "Settle thread"],
      [peer, "Settle thread"],
      [woke, "Settle thread"],
      [work, "Settle thread"],
      [looseWork, "Settle thread"],
      [asleep, "Wake thread now"],
      [looseAsleep, "Wake thread now"],
      [done, "Un-settle thread"],
    ] as const) {
      const row = page.getByRole("button", { name: new RegExp(`^${thread.title}`) });
      const title = row.element().querySelector("[data-sidebar-pill-title]")!;
      const details = row.element().querySelector("[data-sidebar-pill-details]")!;
      const restingIcon = title.querySelector("[data-sidebar-pill-resting-icon]")!;
      const restingBounds = restingIcon.getBoundingClientRect();
      expect(title.textContent).toContain(thread.title);
      expect(getComputedStyle(title.firstElementChild!).textOverflow).toBe("clip");
      expect(details.textContent).not.toContain(thread.title);
      const device = details.querySelector("[data-sidebar-pill-device]")!;
      expect(device.querySelector(".sr-only")?.textContent).toBe("Render scenarios");
      const nickname = device.querySelector('span[aria-hidden="true"]')!;
      expect(nickname.textContent).toBe("REN");
      expect(nickname.getBoundingClientRect().width).toBeGreaterThan(1);
      const provider = details.querySelector("[data-sidebar-pill-provider]")!;
      expect(provider.querySelector("svg, img")).not.toBeNull();
      expect(provider.textContent).toBe("");
      expect(details.querySelector("[data-sidebar-pill-pr]")?.textContent ?? null).toBe(
        thread === peer ? "42" : null,
      );
      const showWorking = thread === work || thread === looseWork;
      const edge = getComputedStyle(row.element(), "::before");
      const borderStyle = showWorking ? "dotted" : "solid";
      const borderWidth = showWorking ? "2px" : "1px";
      expect(edge.borderTopStyle).toBe(borderStyle);
      expect(edge.borderRightStyle).toBe(borderStyle);
      expect(edge.borderBottomStyle).toBe(borderStyle);
      expect(edge.borderLeftStyle).toBe(borderStyle);
      expect(edge.borderTopWidth).toBe(borderWidth);
      expect(edge.borderRightWidth).toBe(borderWidth);
      expect(edge.borderBottomWidth).toBe(borderWidth);
      expect(edge.borderLeftWidth).toBe(borderWidth);
      expect(edge.borderTopLeftRadius).toBe(getComputedStyle(row.element()).borderTopLeftRadius);
      const working = details.querySelector("[data-sidebar-pill-working]");
      expect(Boolean(working)).toBe(showWorking);
      if (working) {
        expect(
          working.querySelector(
            thread === looseWork ? ".lucide-circle-dot-dashed" : ".lucide-circle-dashed",
          ),
        ).not.toBeNull();
        expect(working.textContent).toMatch(/^\d/);
        expect(working.textContent).not.toMatch(/Working|Waiting/);
        expect(provider.getBoundingClientRect().right).toBeLessThan(
          working.getBoundingClientRect().left,
        );
      }
      const titleBounds = title.getBoundingClientRect();
      const detailBounds = details.getBoundingClientRect();
      expect(
        Math.abs((working ?? provider).getBoundingClientRect().right - detailBounds.right),
      ).toBeLessThan(1);
      expect(titleBounds.bottom).toBeLessThanOrEqual(detailBounds.top);
      if (thread === woke) {
        const alarm = restingIcon.querySelector("svg")!.getBoundingClientRect();
        expect(alarm.width).toBeLessThanOrEqual(16);
        expect(alarm.height).toBeLessThanOrEqual(16);
        expect(restingIcon.textContent).not.toContain("Woke");
      }
      await userEvent.hover(row);
      if (thread === woke) {
        await expect.element(row.getByRole("button", { name: "Woke from snooze" })).toBeVisible();
        await vi.waitFor(() => expect(getComputedStyle(restingIcon).opacity).toBe("0"));
      }
      const action = row.getByRole("button", { name: actionName }).element();
      const rowBounds = row.element().getBoundingClientRect();
      const actionBounds = action.getBoundingClientRect();
      await vi.waitFor(() => {
        const hit = document.elementFromPoint(
          actionBounds.x + actionBounds.width / 2,
          actionBounds.y + actionBounds.height / 2,
        );
        expect(action.contains(hit), thread.title).toBe(true);
      });
      expect(
        Math.abs(
          actionBounds.x + actionBounds.width / 2 - restingBounds.x - restingBounds.width / 2,
        ),
      ).toBeLessThan(1);
      trailingInsets.push(rowBounds.right - actionBounds.right);
    }
    expect(Math.max(...trailingInsets) - Math.min(...trailingInsets)).toBeLessThan(1);

    const groupToggles = page.getByRole("button", {
      name: /^Smart view for (Running|Snoozed) group$/,
    });
    await expect.element(groupToggles).toHaveLength(2);
    const runningToggle = page.getByRole("button", { name: "Smart view for Running group" });
    const snoozedToggle = page.getByRole("button", { name: "Smart view for Snoozed group" });
    const tint = (element: Element) =>
      getComputedStyle(element.closest("li")!, "::before").backgroundColor;
    expect(tint(runningToggle.element())).not.toBe("rgba(0, 0, 0, 0)");
    expect(tint(snoozedToggle.element())).toBe("rgba(0, 0, 0, 0)");
    for (const [thread, header] of [
      [peer, runningToggle.element()],
      [work, runningToggle.element()],
      [asleep, snoozedToggle.element()],
    ] as const) {
      const row = page.getByRole("button", { name: new RegExp(`^${thread.title}`) }).element();
      const rowStyle = getComputedStyle(row);
      expect(tint(row)).toBe(tint(header));
      expect(rowStyle.getPropertyValue("--thread-group")).toBe("");
      expect(rowStyle.opacity).toBe("1");
      if (theme === "legacy Ripple theme") {
        expect(rowStyle.getPropertyValue("--ripple-project-accent")).toBe("transparent");
      }
    }

    const peerRow = page.getByRole("button", { name: new RegExp(`^${peer.title}`) });
    const composer = useComposerDraftStore.getState();
    const peerRef = scopeThreadRef(ENVIRONMENT_ID, peer.id);
    using _draft = { [Symbol.dispose]: () => composer.setPrompt(peerRef, "") };
    composer.setPrompt(peerRef, "Unsent draft");
    const pencil = peerRow.getByRole("img", { name: "Unsent draft" });
    await expect.element(pencil).toBeVisible();
    const pencilBounds = pencil.element().getBoundingClientRect();
    const favicon = pencil.element().nextElementSibling!;
    expect(favicon.firstElementChild).not.toBeNull();
    expect(pencilBounds.right).toBeLessThanOrEqual(favicon.getBoundingClientRect().left);
    const peerBackground = getComputedStyle(peerRow.element()).backgroundColor;
    await peerRow.hover();
    const snooze = peerRow.getByRole("button", { name: "Snooze thread" });
    await expect.element(snooze).toBeEnabled();
    const controls = ["Discard draft", "Snooze thread", "Settle thread"].map((name) => {
      const button = peerRow.getByRole("button", { name }).element();
      const bounds = button.getBoundingClientRect();
      const icon = button.querySelector("svg")!.getBoundingClientRect();
      return {
        x: icon.x + icon.width / 2,
        y: icon.y + icon.height / 2,
        width: icon.width,
        offset: icon.x + icon.width / 2 - bounds.x - bounds.width / 2,
      };
    });
    for (const control of controls) {
      expect(Math.abs(control.offset)).toBeLessThan(1);
      expect(control.width).toBe(controls[0]!.width);
      expect(control.y).toBe(controls[0]!.y);
    }
    const [discardX, snoozeX, settleX] = controls.map((control) => control.x);
    expect(Math.abs(snoozeX! - discardX! - (settleX! - snoozeX!))).toBeLessThan(1);
    await snooze.click();
    await expect.element(page.getByRole("menuitem", { name: /Custom/ })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("menuitem", { name: /Custom/ })).not.toBeInTheDocument();
    await peerRow.click();
    await expect.element(peerRow).toHaveAttribute("aria-current", "page");
    expect(getComputedStyle(peerRow.element()).backgroundColor).not.toBe(peerBackground);
    expect(tint(peerRow.element())).toBe(tint(runningToggle.element()));
    const selectedTint = getComputedStyle(peerRow.element()).backgroundColor;
    await page.getByRole("button", { name: "Collapse group Running group" }).first().click();
    await expect.element(peerRow).toBeVisible();
    const wokeRow = page.getByRole("button", { name: new RegExp(`^${woke.title}`) });
    await expect.element(wokeRow).toBeVisible();
    await expect.element(runningToggle).toHaveAccessibleDescription("1 to see");
    const badge = runningToggle.element().querySelector(".lucide-eye")?.parentElement;
    expect(badge).toBeVisible();
    expect(badge?.textContent).toBe("1");
    expect(runningToggle.element().textContent).not.toContain("thread with a pull request");
    if (theme === "default") {
      await updateClientSettings({ sidebarThreadGroupTint: false });
      await vi.waitFor(() => expect(tint(runningToggle.element())).toBe("rgba(0, 0, 0, 0)"));
      expect(tint(wokeRow.element())).toBe("rgba(0, 0, 0, 0)");
      await updateClientSettings({ sidebarThreadGroupTint: true });
      await vi.waitFor(() => expect(tint(runningToggle.element())).not.toBe("rgba(0, 0, 0, 0)"));
    }
    await updateFakeThreadShell(woke.id, {
      lastVisitedAt: DateTime.makeUnsafe("2026-03-17T20:12:28.000Z"),
    });
    await expect.element(wokeRow).not.toBeInTheDocument();
    expect(getComputedStyle(peerRow.element()).backgroundColor).toBe(selectedTint);
    await page.getByRole("button", { name: "Expand group Running group" }).first().click();
    expect(snoozedToggle.element().querySelector(".lucide-list-tree")).not.toBeNull();
    await router.navigate({ to: "/settings/custom", hash: "custom-sidebar-group-icons" });
    const switchIcons = page.getByRole("switch", { name: "Show thread group icons" });
    await expect.element(switchIcons).toBeChecked();
    await switchIcons.click();
    await router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: home.id },
    });
    await expect.element(groupToggles).toHaveLength(2);
    for (const header of groupToggles.elements()) {
      expect(header.querySelector(".lucide-list-tree")).toBeNull();
      expect(header.getAttribute("aria-pressed")).toBe("true");
    }
    await router.navigate({ to: "/settings/custom", hash: "custom-sidebar-group-icons" });
    await expect.element(switchIcons).not.toBeChecked();
    const workingInside = page.getByRole("switch", {
      name: "Keep running threads inside their groups",
    });
    await expect.element(workingInside).toBeChecked();
    await expect
      .element(page.getByRole("switch", { name: "Show groups in Working" }))
      .toBeDisabled();
    const pillSetting = page.getByRole("switch", { name: "Two-line thread pills" });
    await expect.element(pillSetting).toBeChecked();
    await pillSetting.click();
    await router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: home.id },
    });
    expect(document.querySelector("[data-sidebar-thread-pill]")).toBeNull();
  },
);

it("returns a loaded queued message to the ordinary draft and stashes unsent work only on success", async () => {
  const history = threadWithHistory("return-queued", 2);
  const queued = {
    ...history.runs[1]!,
    status: "queued" as const,
    startedAt: null,
    completedAt: null,
  };
  const thread = { ...history, runs: [history.runs[0]!, queued], items: history.items.slice(0, 2) };
  let refuseCancel = true;
  using _environment = installFakeEnvironment([thread], {
    acceptCommands: true,
    holdCommand: (command) => refuseCancel && command.type === "queued-run.cancel",
  });
  const ref = scopeThreadRef(ENVIRONMENT_ID, thread.id);
  const drafts = useComposerDraftStore.getState();
  const stashed = () =>
    usePromptStashStore
      .getState()
      .entries.filter((entry) => entry.sourceThreadKey === scopedThreadKey(ref));
  using _cleanup = {
    [Symbol.dispose]() {
      drafts.setPrompt(ref, "");
      for (const entry of stashed()) usePromptStashStore.getState().takeEntry(entry.id);
    },
  };
  drafts.setPrompt(ref, "Keep my unsent work");
  await using _app = await openApp(`/${ENVIRONMENT_ID}/${thread.id}`);
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toHaveTextContent("Keep my unsent work");
  await expect.element(page.getByLabelText("Edit queued message")).toBeVisible();
  const button = page.getByRole("button", { name: "Return to composer" });
  await expect.element(button).not.toBeInTheDocument();
  pushThreadEvent({
    id: EventId.make("load-queued-message"),
    type: "message.updated",
    threadId: thread.id,
    occurredAt: queued.requestedAt,
    payload: {
      id: queued.userMessageId,
      threadId: thread.id,
      runId: queued.id,
      nodeId: null,
      role: "user",
      createdBy: "user",
      creationSource: "web",
      text: "Run the release checks",
      attachments: [],
      streaming: false,
      createdAt: queued.requestedAt,
      updatedAt: queued.requestedAt,
    },
  });

  await button.click();
  const cancellations = () =>
    dispatchedCommands().filter((command) => command.type === "queued-run.cancel");
  await vi.waitFor(() =>
    expect(cancellations()).toEqual([
      expect.objectContaining({ threadId: thread.id, runId: queued.id }),
    ]),
  );
  await rejectPendingCommand("Cancellation refused");
  await expect.element(button).toBeEnabled();
  await expect.element(editor).toHaveTextContent("Keep my unsent work");
  expect(stashed()).toEqual([]);

  refuseCancel = false;
  await button.click();
  await expect.element(editor).toHaveTextContent("Run the release checks");
  expect(cancellations()).toHaveLength(2);
  pushThreadEvent({
    id: EventId.make("cancel-queued-message"),
    type: "run.updated",
    threadId: thread.id,
    runId: queued.id,
    occurredAt: queued.requestedAt,
    payload: {
      ...queued,
      status: "cancelled",
      queuePosition: null,
      completedAt: queued.requestedAt,
    },
  });
  await expect.element(button).not.toBeInTheDocument();
  expect(drafts.getComposerDraft(ref)?.prompt).toBe("Run the release checks");
  expect(stashed().map((entry) => entry.prompt)).toEqual(["Keep my unsent work"]);
});
