import "~/index.css";
import {
  EnvironmentId,
  NodeId,
  ThreadId,
  RuntimeRequestId,
  ProviderInstanceId,
  ProviderDriverKind,
  IsoDateTime,
  type OrchestrationV2ThreadFamily,
  type OrchestrationV2PendingRuntimeRequestSummary,
  type ServerProvider,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  projection: null as unknown,
  commandSucceeds: false,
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

vi.mock(import("../../customMacFrontend"), () => ({ isCustomMacFrontend: true }));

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
      threadFamily: () => state.familyQuery as never,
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
  useQuietThreadProjection: ((ref: unknown) =>
    ref === null ? null : { projection: state.projection }) as never,
  useThreadRelationshipShells: (() =>
    state.projection === null
      ? []
      : [(state.projection as { thread: unknown }).thread, ...state.relatedShells]) as never,
  useDescendantSubagentShells: () => [],
  useProjects: (() => []) as never,
  useProject: () => null,
  useHiddenThreadKeys: (() => new Set()) as never,
  useAnyEnvironmentHiding: (() => false) as never,
}));
vi.mock(import("../../state/environments"), () => ({
  // The click rule reads the client setting, whose module asks for these.
  useEnvironments: (() => []) as never,
  usePrimaryEnvironment: (() => null) as never,
  useEnvironment: ((id: EnvironmentId | null) =>
    id !== null && id === state.connectedEnvironment
      ? { label: "Linked machine", connection: { phase: "connected" } }
      : null) as never,
  useEnvironmentProviders: () => state.providers,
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
vi.mock(import("../../state/use-atom-command"), () => ({
  useAtomCommand: (() => async () =>
    state.commandSucceeds
      ? AsyncResult.success(undefined)
      : AsyncResult.failure(Cause.fail(new Error("Connection lost")))) as never,
}));

import { scopeThreadRef } from "@t3tools/client-runtime/environment";

import { render } from "../../../test/render";
import { isMacPlatform } from "../../lib/utils";
import { selectThreadRightPanelState, useRightPanelStore } from "../../rightPanelStore";
import { makeThreadProjectionFixture } from "../../test-fixtures";
import { ToastProvider } from "../ui/toast";
import { ThreadRelationshipsPanel } from "./ThreadRelationshipsControl";

const environmentId = EnvironmentId.make("environment");
const threadId = ThreadId.make("fork");

function setup() {
  useRightPanelStore.setState(useRightPanelStore.getInitialState());
  state.commandSucceeds = false;
  state.relatedShells = [];
  state.remoteShells.clear();
  state.connectedEnvironment = null;
  state.family = null;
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
    { ...settled, shell: { ...settled.shell, settledOverride: "settled", settledAt: now } },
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
    ...agents.map(({ shell }) => shell),
  ];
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
