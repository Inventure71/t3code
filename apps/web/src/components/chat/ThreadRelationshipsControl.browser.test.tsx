import "~/index.css";
import {
  EnvironmentId,
  IsoDateTime,
  NodeId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ThreadFamily,
  OrchestrationV2PendingRuntimeRequestSummary,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  projection: null as unknown,
  commandSucceeds: false,
  dispatch: vi.fn(),
  descendants: [] as unknown[],
  relatedShells: [] as unknown[],
  remoteShells: new Map<string, { title: string }>(),
  connectedEnvironment: null as EnvironmentId | null,
  family: null as OrchestrationV2ThreadFamily | null,
  familyQuery: {},
  providers: new Map<EnvironmentId, ReadonlyArray<ServerProvider>>(),
  threadTitles: {} as Record<string, string>,
  threadTitlesLookup: "settled" as "settled" | "pending" | "failed",
  archivedThreads: [] as unknown[],
}));

vi.mock(import("../../customDesktopFrontend"), () => ({
  isCustomDesktopFrontend: true,
  desktopCapabilities: { custom: true, gloss: true },
}));

vi.mock(import("../../state/customAgents"), () => ({
  useAgentChildren: () => [],
  useAgentPlan: ((ref: { threadId: string } | null) =>
    ref?.threadId === "working"
      ? {
          previous: false,
          plan: {
            steps: [
              { id: "1", text: "Build", status: "completed" },
              { id: "2", text: "Check", status: "running" },
            ],
          },
        }
      : null) as never,
}));

vi.mock(import("../DeviceBadge"), () => ({
  DeviceBadge: ({ environmentId, fallbackLabel }) => (
    <span data-test-device={environmentId}>{fallbackLabel}</span>
  ),
}));

vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((atom: unknown) =>
    atom === null
      ? { data: null, isSuccess: false, isPending: false }
      : atom === state.familyQuery || state.threadTitlesLookup === "settled"
        ? {
            data: atom === state.familyQuery ? state.family : state.threadTitles,
            isSuccess: true,
            isPending: false,
            error: null,
          }
        : {
            data: null,
            isSuccess: false,
            isPending: state.threadTitlesLookup === "pending",
            error: state.threadTitlesLookup === "failed" ? "Lookup failed" : null,
          }) as never,
}));

vi.mock(import("../../state/orchestration"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    orchestrationEnvironment: {
      ...actual.orchestrationEnvironment,
      threadFamily: () => null as never,
    },
  };
});

vi.mock(import("@effect/atom-react"), async (original) => ({
  ...(await original()),
  useAtomValue: (() => false) as never,
}));

vi.mock(import("../../state/entities"), () => ({
  useReopenedRemoteTasks: () => new Set(),
  useQuietThreadShell: ((ref: { environmentId: EnvironmentId; threadId: ThreadId } | null) =>
    ref ? (state.remoteShells.get(`${ref.environmentId}/${ref.threadId}`) ?? null) : null) as never,
  useQuietThreadShellSelector: ((
    ref: { environmentId: EnvironmentId; threadId: ThreadId } | null,
    select: (shell: { title: string } | null) => unknown,
  ) =>
    select(
      ref ? (state.remoteShells.get(`${ref.environmentId}/${ref.threadId}`) ?? null) : null,
    )) as never,
  useQuietThreadProjection: ((ref: unknown) =>
    ref === null ? null : { projection: state.projection }) as never,
  useThreadRelationshipShells: (() =>
    state.projection === null
      ? []
      : [(state.projection as { thread: unknown }).thread, ...state.relatedShells]) as never,
  useDescendantSubagentShells: (() => state.descendants) as never,
  useProjects: (() => []) as never,
  useProject: () => null,
  useHiddenThreadKeys: (() => new Set()) as never,
  useAnyEnvironmentHiding: (() => false) as never,
  useSubagentChildShellsComplete: () => false,
  useThreadHasSubagents: (() => false) as never,
}));
vi.mock(import("../../state/environments"), () => ({
  // The click rule reads the client setting, whose module asks for these.
  useEnvironments: (() => []) as never,
  usePrimaryEnvironment: (() => null) as never,
  useEnvironmentLabel: ((id: EnvironmentId | null) =>
    id !== null && id === state.connectedEnvironment ? "Linked machine" : null) as never,
  useEnvironmentConnected: ((id: EnvironmentId | null) =>
    id !== null && id === state.connectedEnvironment) as never,
  useEnvironmentProvidersIgnoringCheckedAt: () => state.providers,
  useEnvironmentMachines: () => new Map([[environmentId, "laptop" as const]]),
}));
vi.mock(import("../../state/peerLinks"), () => ({
  peerLinkEnvironment: { readThread: {} } as never,
  useLinkedEnvironments: (() => new Map()) as never,
}));
vi.mock(import("../../lib/archivedThreadsState"), () => ({
  useArchivedThreadSnapshots: (() => ({
    snapshots: [{ environmentId: "environment", snapshot: { threads: state.archivedThreads } }],
  })) as never,
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));
vi.mock(import("../../state/use-atom-command"), () => ({
  useAtomCommand: (() => async (target: unknown) => {
    state.dispatch(target);
    return state.commandSucceeds
      ? AsyncResult.success(undefined)
      : AsyncResult.failure(Cause.fail(new Error("Connection lost")));
  }) as never,
}));

import { scopeThreadRef } from "@t3tools/client-runtime/environment";

import { render } from "../../../test/render";
import { isMacPlatform } from "../../lib/utils";
import { selectThreadRightPanelState, useRightPanelStore } from "../../rightPanelStore";
import { threadFamilies } from "../../state/threads";
import { makeThreadFixture, makeThreadProjectionFixture } from "../../test-fixtures";
import { ToastProvider } from "../ui/toast";
import { ThreadRelationshipsPanel } from "./ThreadRelationshipsControl";

const environmentId = EnvironmentId.make("environment");
const threadId = ThreadId.make("fork");

function setup() {
  useRightPanelStore.setState(useRightPanelStore.getInitialState());
  state.commandSucceeds = false;
  state.dispatch.mockClear();
  state.relatedShells = [];
  state.descendants = [];
  state.remoteShells.clear();
  state.connectedEnvironment = null;
  state.family = null;
  state.familyQuery = threadFamilies.familyAtom(environmentId, threadId);
  state.providers = new Map();
  state.threadTitles = { source: "Source" };
  state.threadTitlesLookup = "settled";
  state.archivedThreads = [];
  state.projection = {
    thread: {
      id: threadId,
      title: "Fork",
      activeProviderThreadId: null,
      lineage: { parentThreadId: ThreadId.make("source"), relationshipToParent: "fork" },
      forkedFrom: null,
    },
    runs: [{ id: "run", ordinal: 1, status: "completed" }],
    subagents: [],
    contextTransfers: [],
    providerThreads: [],
    providerSessions: [{ id: "session", status: "ready" }],
  };
}

it.each([["merge", "Could not merge back"]])(
  "clears the previous %s error after a successful retry",
  async (action, title) => {
    setup();
    await using screen = await render(
      <ToastProvider timeout={0} position="bottom-right">
        <div style={{ width: "17.5rem" }}>
          <ThreadRelationshipsPanel
            environmentId={environmentId}
            threadId={threadId}
            showLineage
            showSideChats
          />
        </div>
      </ToastProvider>,
      { router: "/environment/fork" },
    );

    const runAction = async () => {
      if (action === "merge") {
        await screen.getByRole("button", { name: "Merge back to source conversation" }).click();
      } else {
        await screen.getByRole("button", { name: "More thread actions" }).click();
        await page.getByRole("menuitem", { name: "Disconnect agent session" }).click();
      }
    };

    await runAction();
    await expect.element(page.getByText(title, { exact: true })).toBeVisible();
    expect(screen.router?.state.location.pathname).toBe("/environment/fork");

    state.commandSucceeds = true;
    await runAction();

    await expect.element(page.getByText(title, { exact: true })).not.toBeInTheDocument();
    await vi.waitFor(() => {
      expect(screen.router?.state.location.pathname).toBe(
        action === "merge" ? "/environment/source" : "/environment/fork",
      );
    });
    if (action === "disconnect") {
      await expect
        .element(screen.getByRole("button", { name: "More thread actions" }))
        .toBeEnabled();
    }
  },
);

it("waits for the title lookup before showing a transfer whose thread has no shell", async () => {
  setup();
  const deletedSideChat = "deleted-side-chat";
  state.projection = {
    ...(state.projection as object),
    contextTransfers: [
      {
        sourceThreadId: threadId,
        targetThreadId: ThreadId.make(deletedSideChat),
        status: "completed",
      },
    ],
  };
  const panel = (
    <ThreadRelationshipsPanel
      environmentId={environmentId}
      threadId={threadId}
      showLineage
      showSideChats
    />
  );

  state.threadTitlesLookup = "pending";
  const pending = await render(panel);
  await expect.element(pending.getByText("source", { exact: true })).toBeVisible();
  expect(pending.container.textContent).not.toContain(deletedSideChat);
  await pending[Symbol.asyncDispose]();

  state.threadTitlesLookup = "failed";
  await using failed = await render(panel);
  await expect.element(failed.getByText(deletedSideChat, { exact: true })).toBeVisible();
});

it("opens an idle child beside the thread, and in its place with the modifier", async () => {
  setup();
  const projection = makeThreadProjectionFixture();
  const childId = ThreadId.make("omitted-child");
  const environmentId = EnvironmentId.make("local");
  state.familyQuery = threadFamilies.familyAtom(environmentId, projection.thread.id);
  state.projection = {
    ...projection,
    subagents: [
      {
        id: NodeId.make("agent"),
        threadId: projection.thread.id,
        runId: null,
        parentNodeId: NodeId.make("parent"),
        origin: "app_owned",
        createdBy: "agent",
        driver: "codex",
        providerInstanceId: projection.thread.providerInstanceId,
        providerThreadId: null,
        childThreadId: childId,
        nativeTaskRef: null,
        prompt: "Inspect the change",
        title: "Idle child",
        model: null,
        status: "completed",
        result: null,
        startedAt: null,
        completedAt: projection.thread.updatedAt,
        updatedAt: projection.thread.updatedAt,
      },
    ],
  };
  await using screen = await render(
    <ThreadRelationshipsPanel
      environmentId={environmentId}
      threadId={projection.thread.id}
      showLineage
      showSideChats
    />,
  );
  await screen.getByRole("button", { name: "More thread actions" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Legacy", exact: true }).click();
  await screen.getByRole("button", { name: /Previous agents/ }).click();
  const child = screen.getByRole("button", { name: /Idle child/ });
  await expect.element(child).toBeEnabled();
  const panelRef = scopeThreadRef(environmentId, projection.thread.id);
  const panel = () =>
    selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, panelRef);
  await child.click();
  expect(panel()).toMatchObject({
    isOpen: true,
    activeSurfaceId: "thread:omitted-child",
    surfaces: [{ kind: "thread", threadId: childId }],
  });
  expect(screen.router?.state.location.pathname).toBe("/");
  // Idle children can be omitted from the shell; the route loads the child's own detail.
  await child.click({ modifiers: [isMacPlatform(navigator.platform) ? "Meta" : "Control"] });
  await vi.waitFor(() =>
    expect(screen.router?.state.location.pathname).toBe("/local/omitted-child"),
  );
  expect(panel().surfaces).toHaveLength(1);
});

it("shows a nested agent’s model and targets the open thread for a tree stop", async () => {
  setup();
  const projection = makeThreadProjectionFixture();
  const root = { ...projection.thread, id: threadId };
  state.projection = { ...projection, thread: root, subagents: [] };
  const coordinator = {
    ...root,
    id: ThreadId.make("coordinator"),
    title: "Coordinator",
    status: "running",
    lineage: { rootThreadId: threadId, parentThreadId: threadId, relationshipToParent: "subagent" },
  };
  state.relatedShells = [coordinator];
  state.descendants = [
    coordinator,
    {
      ...coordinator,
      id: ThreadId.make("worker"),
      title: "Nested worker",
      modelSelection: { ...root.modelSelection, model: "nested-model" },
      lineage: { ...coordinator.lineage, parentThreadId: coordinator.id },
    },
  ];
  await using screen = await render(
    <ThreadRelationshipsPanel
      environmentId={environmentId}
      threadId={threadId}
      showLineage
      showSideChats
    />,
    { router: "/environment/fork" },
  );
  await screen.getByText("Nested worker", { exact: true }).hover();
  await expect.element(page.getByText("nested-model", { exact: true })).toBeVisible();
  state.commandSucceeds = true;
  await screen.getByRole("button", { name: "More thread actions" }).click();
  const stopTree = page.getByRole("menuitem", { name: "Stop entire tree" });
  await expect.element(stopTree).toBeVisible();
  await stopTree.click();
  expect(state.dispatch).toHaveBeenCalledExactlyOnceWith({
    environmentId,
    input: { threadId, stopScope: "tree" },
  });
});

it("keeps live work and unsettled failures in Active and identifies who should answer", async () => {
  setup();
  const projection = makeThreadProjectionFixture();
  const now = DateTime.makeUnsafe("2026-01-01T00:00:00.000Z");
  using _clock = vi.spyOn(Date, "now").mockReturnValue(DateTime.toEpochMillis(now));
  const sourceId = ThreadId.make("source");
  const providerId = ProviderInstanceId.make("codex-hub");
  const agent = (
    slug: string,
    title: string,
    status: "running" | "waiting" | "completed" | "failed",
    pendingRuntimeRequest: OrchestrationV2PendingRuntimeRequestSummary | null = null,
  ) => {
    const id = ThreadId.make(slug);
    return {
      task: {
        id: NodeId.make(slug),
        threadId,
        childThreadId: id,
        parentNodeId: NodeId.make("parent"),
        origin: "app_owned" as const,
        driver: "codex",
        providerInstanceId: providerId,
        status,
        title,
        startedAt: now,
        completedAt: status === "completed" || status === "failed" ? now : null,
        updatedAt: now,
      },
      shell: {
        ...projection.thread,
        id,
        title,
        status,
        branch: "feature-agent",
        worktreePath: slug === "ordinary" ? "/other/agent-checkout" : "/worktrees/agent-checkout",
        providerInstanceId: providerId,
        modelSelection: { ...projection.thread.modelSelection, instanceId: providerId },
        lineage: {
          rootThreadId: threadId,
          parentThreadId: threadId,
          relationshipToParent: "subagent" as const,
        },
        pendingRuntimeRequest,
      },
    };
  };
  const coordinator = agent("coordinator", "Finished coordinator", "completed");
  const working = agent("working", "Worktree agent", "running");
  const blocked = agent("blocked", "Waiting on another thread", "running");
  const settled = agent("settled", "Settled failure", "failed");
  const agents = [
    settled,
    coordinator,
    { ...working, task: { ...working.task, parentNodeId: coordinator.task.id } },
    { ...blocked, shell: { ...blocked.shell, blockedOnThreadWait: true } },
    agent("done", "Finished agent", "completed"),
    agent("failed", "Failed agent", "failed"),
    agent("ordinary", "Ordinary question", "waiting", {
      id: RuntimeRequestId.make("ordinary"),
      kind: "user_input",
      createdAt: now,
    }),
    agent("secure", "Secure card", "waiting", {
      id: RuntimeRequestId.make("secure"),
      kind: "user_input",
      createdAt: now,
      userOnly: true,
    }),
    agent("approval", "Approval card", "waiting", {
      id: RuntimeRequestId.make("approval"),
      kind: "command",
      createdAt: now,
    }),
  ];
  state.projection = {
    ...projection,
    thread: {
      ...projection.thread,
      id: threadId,
      branch: "feature-agent",
      worktreePath: "/worktrees/agent-checkout",
      lineage: { rootThreadId: sourceId, parentThreadId: sourceId, relationshipToParent: "fork" },
    },
    subagents: agents.map(({ task }) => task),
  };
  state.connectedEnvironment = environmentId;
  state.providers = new Map([
    [
      environmentId,
      [
        {
          instanceId: providerId,
          driver: ProviderDriverKind.make("codex"),
          displayName: "Codex Hub",
          accentColor: "#4F80FF",
          enabled: true,
          installed: true,
          version: null,
          status: "ready",
          auth: { status: "authenticated" },
          checkedAt: IsoDateTime.make("2026-01-01T00:00:00.000Z"),
          models: [],
          slashCommands: [],
          skills: [],
        },
      ],
    ],
  ]);
  state.relatedShells = [
    { ...projection.thread, id: sourceId, title: "Source", branch: "main", status: "idle" },
    {
      ...projection.thread,
      id: ThreadId.make("fork-child"),
      title: "Fork child",
      status: "idle",
      lineage: { rootThreadId: sourceId, parentThreadId: threadId, relationshipToParent: "fork" },
    },
    ...agents.filter((entry) => entry !== settled).map(({ shell }) => shell),
  ];
  // Only the shared family knows this omitted failure was settled.
  state.family = {
    snapshotSequence: 1,
    threads: [
      {
        ...makeThreadFixture().source,
        ...settled.shell,
        settledOverride: "settled",
        settledAt: now,
      },
    ],
  };
  await using screen = await render(
    <div style={{ width: "17.5rem" }}>
      <ThreadRelationshipsPanel
        environmentId={environmentId}
        threadId={threadId}
        showLineage
        showSideChats
      />
    </div>,
    { router: "/environment/fork" },
  );
  const source = screen.getByRole("button", { name: "Parent Source" });
  await expect.element(source).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Child Fork child" })).toBeVisible();
  await expect
    .element(screen.getByRole("heading", { name: "Related threads" }))
    .not.toBeInTheDocument();
  expect(source.element().querySelector("[data-lineage-pill]")).toBeNull();
  const title = screen.getByText("Worktree agent", { exact: true });
  await expect.element(title).toBeVisible();
  const context = screen.getByRole("button", { name: "Finished coordinator" });
  await expect.element(context).toBeVisible();
  expect(context.element().querySelector("[data-lineage-pill]")).toBeNull();
  expect(
    title.element().compareDocumentPosition(source.element()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await expect.element(screen.getByText("Finished agent")).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: /Ordinary question.*Waiting for parent/ }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: /Secure card.*Needs input/ }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: /Approval card.*Needs approval/ }))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: /Failed agent.*Failed/ })).toBeVisible();
  expect(screen.container.textContent).not.toContain("Settled failure");
  await expect.element(screen.getByText("1 failed", { exact: true })).toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: /Waiting on another thread.*Blocked/ }))
    .toBeVisible();
  await expect.element(screen.getByText("2 waiting", { exact: true })).toBeInTheDocument();
  await expect.element(screen.getByText("1 running", { exact: true })).toBeInTheDocument();

  const pill = title.element().closest("[data-lineage-pill]")!;
  expect(pill.querySelector("[data-agent-progress]")?.getAttribute("data-agent-progress")).toBe(
    "1/2",
  );
  expect(pill.querySelector("[data-agent-provider] .sr-only")?.textContent).toContain("Codex Hub");
  const provider = pill.querySelector("[data-agent-provider]")!;
  expect(provider.querySelector("svg")).not.toBeNull();
  const titleWidth = title.element().getBoundingClientRect().width;
  expect(provider.getBoundingClientRect().right).toBeCloseTo(pill.getBoundingClientRect().right, 0);
  expect(provider.checkVisibility({ opacityProperty: true })).toBe(true);
  expect(pill.querySelector("[data-test-device]")?.getAttribute("data-test-device")).toBe(
    environmentId,
  );
  expect(pill.querySelector("[data-agent-checkout]")?.textContent).toBe("agent-checkout");
  expect(pill.textContent).not.toContain("/worktrees/");
  expect(pill.querySelector("[data-agent-status] .sr-only")?.textContent).toBe("Running");
  const waiting = screen
    .getByRole("button", { name: /Ordinary question.*Waiting for parent/ })
    .element();
  expect(waiting.querySelector("[data-agent-checkout]")?.textContent).toBe("agent-checkout");
  expect(waiting.querySelector("[data-agent-status] .sr-only")?.textContent).toBe(
    "Waiting for parent",
  );
  const approval = screen.getByRole("button", { name: /Approval card.*Needs approval/ }).element();
  expect(approval.querySelector("[data-agent-status] .sr-only")).toBeNull();
  expect(pill.querySelector("[data-agent-provider] .size-2.rounded-full")).toBeNull();
  const row = title.element().closest<HTMLButtonElement>("[data-lineage-agent-row]")!;
  const activeOutline = getComputedStyle(row, "::before");
  expect(activeOutline.borderTopWidth).toBe("1px");
  const activeColor = activeOutline.borderTopColor;
  const active = screen.getByRole("button", { name: "Active", exact: true });
  const activeToggle = getComputedStyle(active.element());
  expect(activeToggle.textDecorationLine).toBe("underline");
  expect(activeToggle.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  await expect
    .element(screen.getByRole("button", { name: "Legacy", exact: true }))
    .not.toBeInTheDocument();
  await title.hover();
  const stop = screen.getByRole("button", { name: "Stop subagent Worktree agent" });
  await expect.element(stop).toBeVisible();
  const icon = provider.getBoundingClientRect();
  const action = stop.element().getBoundingClientRect();
  expect(stop.element().checkVisibility({ opacityProperty: true })).toBe(true);
  expect(action.x + action.width / 2).toBeCloseTo(icon.x + icon.width / 2, 0);
  expect(action.y + action.height / 2).toBeCloseTo(icon.y + icon.height / 2, 0);
  expect(provider.checkVisibility({ opacityProperty: true })).toBe(false);
  expect(title.element().getBoundingClientRect().width).toBe(titleWidth);
  await expect.element(page.getByText("Worktree · feature-agent", { exact: true })).toBeVisible();
  await expect.element(page.getByText("/worktrees/agent-checkout", { exact: true })).toBeVisible();
  state.commandSucceeds = true;
  await stop.click();
  expect(state.dispatch).toHaveBeenCalledExactlyOnceWith({
    environmentId,
    input: { threadId, subagentId: working.task.id },
  });
  await active.hover();
  expect(provider.checkVisibility({ opacityProperty: true })).toBe(true);
  expect(stop.element().checkVisibility({ opacityProperty: true })).toBe(false);

  await screen.getByRole("button", { name: "All", exact: true }).click();
  await expect
    .element(screen.getByRole("button", { name: /Settled failure.*Failed/ }))
    .toBeVisible();
  await expect.element(screen.getByText("2 failed", { exact: true })).toBeInTheDocument();
  const completed = screen.getByRole("button", { name: /Finished agent.*Done/ });
  await expect.element(completed).toBeVisible();
  const stoppedOutline = getComputedStyle(completed.element(), "::before");
  expect(stoppedOutline.borderTopWidth).toBe("1px");
  expect(stoppedOutline.borderTopColor).not.toBe(activeColor);
  await screen.getByRole("button", { name: "More thread actions" }).click();
  const legacy = page.getByRole("menuitemcheckbox", { name: "Legacy", exact: true });
  await expect.element(legacy).toBeVisible();
  expect(legacy.element().querySelector("svg.lucide-history")).not.toBeNull();
  await legacy.click();
  await expect.element(screen.getByRole("button", { name: /Source Idle/ })).toBeVisible();
  await screen.getByRole("button", { name: /Previous agents/ }).click();
  const finished = screen.getByText("Finished agent", { exact: true });
  await expect.element(finished).toBeVisible();
  expect(finished.element().closest("[data-lineage-pill]")).toBeNull();
});

it("lays a right-to-left parent thread title out right to left", async () => {
  setup();
  const parentTitle = "مراجعة صفحة الإعدادات قبل إطلاق النسخة الجديدة";
  state.threadTitles = { source: parentTitle };
  await using screen = await render(
    <ThreadRelationshipsPanel
      environmentId={environmentId}
      threadId={threadId}
      showLineage
      showSideChats
    />,
  );
  const title = screen.getByText(parentTitle, { exact: true });
  await expect.element(title).toBeVisible();
  expect(title.element().getAttribute("dir")).toBe("rtl");
});

it("lays a right-to-left title out right to left in the Lineage row tooltip", async () => {
  setup();
  const parentTitle = "مراجعة صفحة الإعدادات قبل إطلاق النسخة الجديدة (v2)";
  state.threadTitles = { source: parentTitle };
  await using screen = await render(
    <ThreadRelationshipsPanel
      environmentId={environmentId}
      threadId={threadId}
      showLineage
      showSideChats
    />,
  );
  await screen.getByText(parentTitle, { exact: true }).hover();
  const tooltipTitle = page.getByText(parentTitle, { exact: true }).last();
  await vi.waitFor(() => {
    expect(page.getByText(parentTitle, { exact: true }).all()).toHaveLength(2);
  });
  await expect.element(tooltipTitle).toBeVisible();
  expect(tooltipTitle.element().closest("button")).toBeNull();
  expect(tooltipTitle.element().getAttribute("dir")).toBe("rtl");
});

it("shows a queued follow-up to a linked-environment thread in that thread's one row", async () => {
  setup();
  const projection = makeThreadProjectionFixture();
  const remoteChild = {
    environmentId: EnvironmentId.make("linked"),
    threadId: ThreadId.make("remote-thread"),
    label: "Linked machine",
  };
  const task = (id: string, status: string, startedAt: string, completedAt: string | null) => ({
    id: NodeId.make(id),
    threadId: projection.thread.id,
    runId: null,
    parentNodeId: NodeId.make("parent"),
    origin: "app_owned",
    createdBy: "agent",
    driver: "claudeAgent",
    providerInstanceId: projection.thread.providerInstanceId,
    providerThreadId: null,
    childThreadId: null,
    remoteChild,
    nativeTaskRef: null,
    prompt: id,
    title: "Remote work",
    model: null,
    status,
    result: null,
    startedAt: DateTime.makeUnsafe(startedAt),
    completedAt: completedAt === null ? null : DateTime.makeUnsafe(completedAt),
    updatedAt: DateTime.makeUnsafe(startedAt),
  });
  state.remoteShells.set("linked/remote-thread", { title: "Remote work" });
  state.projection = {
    ...projection,
    subagents: [
      task("delegate", "completed", "2026-12-17T12:45:00.000Z", "2026-12-17T13:10:59.000Z"),
      task("follow-up-1", "running", "2026-12-17T13:11:37.000Z", null),
      task("follow-up-2", "pending", "2026-12-17T13:15:09.000Z", null),
    ],
  };
  await using screen = await render(
    <ThreadRelationshipsPanel
      environmentId={environmentId}
      threadId={projection.thread.id}
      showLineage
      showSideChats
    />,
  );
  const lineage = screen.getByRole("region", { name: "Lineage", exact: true });
  const runningTask = lineage.getByRole("button", { name: /Remote work.*Running/ });
  await expect.element(lineage.getByText("1 running", { exact: true })).toBeVisible();
  await expect.element(runningTask).toBeVisible();
  await lineage.getByRole("button", { name: "All", exact: true }).click();
  await expect.element(runningTask).toBeVisible();
  expect(lineage.getByRole("button", { name: /Remote work/ }).all()).toHaveLength(1);
});

it.each(["All", "Legacy"] as const)(
  "formats subagent tooltip previews as plain text and hides completion placeholders in %s",
  async (view) => {
    setup();
    const projection = makeThreadProjectionFixture();
    const completed = (id: string, title: string, result: string) => ({
      id: NodeId.make(id),
      threadId: projection.thread.id,
      runId: null,
      parentNodeId: NodeId.make("parent"),
      origin: "app_owned",
      createdBy: "agent",
      driver: "codex",
      providerInstanceId: projection.thread.providerInstanceId,
      providerThreadId: null,
      childThreadId: ThreadId.make(id),
      nativeTaskRef: null,
      prompt: title,
      title,
      model: null,
      status: "completed",
      result,
      startedAt: null,
      completedAt: projection.thread.updatedAt,
      updatedAt: projection.thread.updatedAt,
    });
    state.projection = {
      ...projection,
      subagents: [
        completed("md-child", "Markdown child", "## Heading\n**Result:** fixed `src/*.ts`"),
        completed(
          "placeholder-child",
          "Placeholder child",
          "Child task ended with status completed",
        ),
      ],
    };
    await using screen = await render(
      <ThreadRelationshipsPanel
        environmentId={environmentId}
        threadId={projection.thread.id}
        showLineage
        showSideChats
      />,
    );
    if (view === "Legacy") {
      await screen.getByRole("button", { name: "More thread actions" }).click();
      await page.getByRole("menuitemcheckbox", { name: "Legacy", exact: true }).click();
      await screen.getByRole("button", { name: /Previous agents/ }).click();
    } else {
      await screen.getByRole("button", { name: "All", exact: true }).click();
    }

    const waitForTooltip = async (title: string) => {
      let text = "";
      await vi.waitFor(() => {
        const popup = document.querySelector("[data-slot='tooltip-popup']");
        expect(popup?.textContent).toContain(title);
        text = popup?.textContent ?? "";
      });
      return text;
    };

    await screen.getByRole("button", { name: /Markdown child/ }).hover();
    const markdownTooltip = await waitForTooltip("Markdown child");
    expect(markdownTooltip).toContain("Heading Result: fixed src/*.ts");
    expect(markdownTooltip).not.toContain("## Heading");
    expect(markdownTooltip).not.toContain("**Result:**");

    await screen.getByRole("button", { name: /Placeholder child/ }).hover();
    const placeholderTooltip = await waitForTooltip("Placeholder child");
    expect(placeholderTooltip).not.toContain("Child task ended with status completed");
  },
);
