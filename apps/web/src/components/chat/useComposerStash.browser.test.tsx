import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { toKindScopedComposerContextId } from "@t3tools/shared/composerContextReferences";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { useRef } from "react";

import { act, render } from "../../../test/render";
import {
  DraftId,
  hydrateImagesFromPersisted,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { removeLocalStorageItem } from "../../hooks/useLocalStorage";
import { useCustomFrontendPreferences } from "../../customFrontendPreferences";
import { isMacPlatform } from "../../lib/utils";
import {
  PROMPT_STASH_STORAGE_KEY,
  usePromptStashStore,
  writePromptStashStorageForTest,
} from "../../promptStashStore";
import { ToastProvider } from "../ui/toast";
import { ComposerStashBadge } from "./ComposerStashBadge";
import { ComposerStashMenu } from "./ComposerStashMenu";
import { type QueuedMessageStashMove, useComposerStash } from "./useComposerStash";

vi.mock("../../customMacFrontend", () => ({ isCustomMacFrontend: true }));

vi.mock(import("../../state/entities"), async (importOriginal) => {
  const actual = await importOriginal();
  const useProject: typeof actual.useProject = (ref) =>
    ref?.environmentId === "stash-env" && ref.projectId === "project-a"
      ? {
          id: ref.projectId,
          environmentId: ref.environmentId,
          title: "First project",
          workspaceRoot: "/projects/first",
          defaultModelSelection: null,
          projectIcon: { kind: "monogram", text: "FP", color: "blue" },
          scripts: [],
          createdAt: "2026-10-01T00:00:00.000Z",
          updatedAt: "2026-10-01T00:00:00.000Z",
        }
      : null;
  return { ...actual, useProject };
});

vi.mock(import("../../lib/attachmentUploadQueue"), async (importOriginal) => ({
  ...(await importOriginal()),
  verifyStashedAttachmentUpload: async ({ attachmentId }: { attachmentId: string }) =>
    attachmentId.startsWith("expired-")
      ? { status: "missing" as const }
      : { status: "verified" as const },
}));

type StashInput = Parameters<typeof useComposerStash>[0];

function Harness({ input }: { input: StashInput }) {
  const { stashQueue } = useComposerStash(input);
  return (
    <output data-testid="project-stash">
      {stashQueue.map((entry) => entry.prompt).join(", ")}
    </output>
  );
}

function queuedEditInput(
  target: ReturnType<typeof DraftId.make>,
  promptRef: { current: string },
  editingQueuedMessage?: StashInput["editingQueuedMessage"],
): StashInput {
  const environmentId = EnvironmentId.make("stash-env");
  return {
    environmentId,
    linkedEnvironments: new Map(),
    activeProjectId: null,
    composerDraftTarget: target,
    promptRef,
    readAttachmentDraft: () => ({ images: [], files: [] }),
    readTerminalContexts: () => [],
    routeThreadRef: { environmentId, threadId: ThreadId.make("stash-queued-thread") },
    projectSelectionRequired: false,
    pendingUserInputs: [],
    activePendingProgress: null,
    prompt: promptRef.current,
    composerMenuOpen: false,
    isComposerCollapsedMobile: false,
    composerPreviewAnnotations: [],
    composerReviewComments: [],
    composerThreadContexts: [],
    attachmentTargetKey: target,
    isComposerDraftTargetOpen: () => true,
    composerEditorRef: { current: null },
    isRevertingCheckpoint: () => false,
    pendingThreadImportsRef: { current: new Map() },
    setComposerCursor: vi.fn(),
    setComposerTrigger: vi.fn(),
    importContextRecords: () => new Map(),
    expandMobileComposer: vi.fn(),
    ...(editingQueuedMessage ? { editingQueuedMessage } : {}),
  };
}

function pressStashShortcut() {
  const mod = isMacPlatform(navigator.platform) ? { metaKey: true } : { ctrlKey: true };
  window.dispatchEvent(
    new KeyboardEvent("keydown", { key: "s", ...mod, bubbles: true, cancelable: true }),
  );
}

it("stashes by project and shows each project's prompts on navigation", async () => {
  const first = DraftId.make("stash-project-a");
  const second = DraftId.make("stash-project-b");
  using _storage = {
    [Symbol.dispose]: () => {
      useComposerDraftStore.getState().clearComposerContent(first);
      useComposerDraftStore.getState().clearComposerContent(second);
      writePromptStashStorageForTest("");
      removeLocalStorageItem(PROMPT_STASH_STORAGE_KEY);
    },
  };
  const firstInput = {
    ...queuedEditInput(first, { current: "Prompt for the first project" }),
    activeProjectId: ProjectId.make("project-a"),
  };
  const secondInput = {
    ...queuedEditInput(second, { current: "Prompt for the second project" }),
    activeProjectId: ProjectId.make("project-b"),
  };
  await using screen = await render(<Harness input={firstInput} />);
  await act(pressStashShortcut);
  await expect
    .element(screen.getByTestId("project-stash"))
    .toHaveTextContent("Prompt for the first project");

  await screen.rerender(<Harness input={secondInput} />);
  await expect.element(screen.getByTestId("project-stash")).toBeEmptyDOMElement();
  await act(pressStashShortcut);
  await expect
    .element(screen.getByTestId("project-stash"))
    .toHaveTextContent("Prompt for the second project");

  await screen.rerender(<Harness input={firstInput} />);
  await expect
    .element(screen.getByTestId("project-stash"))
    .toHaveTextContent("Prompt for the first project");
});

function ScopedStashHarness({ input }: { input: StashInput }) {
  const {
    stashQueue,
    stashBadgeCount,
    stashBadgeCounts,
    stashPulseKey,
    isStashMenuOpen,
    toggleStashMenuStable,
    stashScopePicker,
    closeStashMenu,
    restoreStashEntryStable,
    deleteStashEntryStable,
  } = useComposerStash(input);
  const composerFormRef = useRef<HTMLFormElement>(null);
  const [, update] = useCustomFrontendPreferences();
  return (
    <>
      <output data-testid="scoped-queue">
        {stashQueue.map((entry) => entry.prompt).join(", ")}
      </output>
      <button type="button" onClick={() => update({ stashScope: "group" })}>
        Group scope
      </button>
      <ComposerStashBadge
        count={stashBadgeCount}
        scopeCounts={stashBadgeCounts}
        menuOpen={isStashMenuOpen}
        pulseKey={stashPulseKey}
        onToggleMenu={toggleStashMenuStable}
      />
      {isStashMenuOpen && (
        <ComposerStashMenu
          composerFormRef={composerFormRef}
          entries={stashQueue}
          scopePicker={stashScopePicker}
          stashShortcutLabel={null}
          onRestore={restoreStashEntryStable}
          onDelete={deleteStashEntryStable}
          onClose={closeStashMenu}
        />
      )}
    </>
  );
}

it("restores within project scope and finds the same group across projects and environments", async () => {
  const preferenceKey = "t3code:custom-frontend-preferences";
  localStorage.removeItem(preferenceKey);
  const a = DraftId.make("shared-group-stash-a");
  const b = DraftId.make("shared-group-stash-b");
  const c = DraftId.make("shared-group-stash-c");
  using _storage = {
    [Symbol.dispose]: () => {
      for (const target of [a, b, c]) useComposerDraftStore.getState().clearComposerContent(target);
      writePromptStashStorageForTest("");
      localStorage.removeItem(PROMPT_STASH_STORAGE_KEY);
      localStorage.removeItem(preferenceKey);
    },
  };
  const promptA = { current: "Shared release prompt" };
  const first = {
    ...queuedEditInput(a, promptA),
    activeProjectId: ProjectId.make("project-a"),
    activeGroupId: "release",
  };
  const promptB = { current: "Separate project prompt" };
  const second = {
    ...queuedEditInput(b, promptB),
    activeProjectId: ProjectId.make("project-b"),
    activeGroupId: "different-release",
  };
  const remote = {
    ...queuedEditInput(c, { current: "" }),
    environmentId: EnvironmentId.make("other-machine"),
    activeProjectId: ProjectId.make("remote-project"),
    activeGroupId: "release",
  };
  await using screen = await render(<ScopedStashHarness input={first} />);
  await act(pressStashShortcut);
  await screen.rerender(<ScopedStashHarness input={second} />);
  await act(pressStashShortcut);
  await screen.rerender(<ScopedStashHarness input={first} />);
  await expect
    .element(screen.getByTestId("scoped-queue"))
    .toHaveTextContent("Shared release prompt");
  await act(pressStashShortcut);
  expect(promptA.current).toBe("Shared release prompt");
  await act(pressStashShortcut);
  expect(promptA.current).toBe("");

  await screen.rerender(<ScopedStashHarness input={remote} />);
  await expect.element(screen.getByTestId("scoped-queue")).toBeEmptyDOMElement();
  const badge = screen.getByRole("button", {
    name: "Open stash. Group stashes: 1 · Project stashes: 0 · All stashes: 2",
  });
  await expect.element(badge).toHaveTextContent("1·0·2");
  await badge.hover();
  await expect
    .element(
      page.getByText("Group stashes: 1 · Project stashes: 0 · All stashes: 2", { exact: true }),
    )
    .toBeVisible();
  await badge.click();
  const allToggle = screen.getByRole("button", { name: "All stashes 2" });
  const projectToggle = screen.getByRole("button", { name: "Project stashes 0" });
  const groupToggle = screen.getByRole("button", { name: "Group stashes 1" });
  const scopePicker = screen.getByRole("group", { name: "Prompt stash scope" });
  expect(Array.from(scopePicker.element().querySelectorAll("button"))).toEqual([
    groupToggle.element(),
    projectToggle.element(),
    allToggle.element(),
  ]);
  await expect.element(projectToggle).toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByTestId("scoped-queue")).toBeEmptyDOMElement();
  await allToggle.click();
  await expect.element(allToggle).toHaveAttribute("aria-pressed", "true");
  await expect
    .element(
      screen.getByRole("button", { name: "Restore stashed prompt: Separate project prompt" }),
    )
    .toBeVisible();
  await expect
    .element(
      screen.getByRole("listitem").filter({ hasText: "Shared release prompt" }).getByText("FP"),
    )
    .toBeVisible();
  await act(() => groupToggle.element().focus());
  await userEvent.keyboard("{Enter}");
  await expect.element(groupToggle).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByTestId("scoped-queue").element().textContent).toBe("Shared release prompt");
  await screen.getByRole("button", { name: "Close stash" }).click();
  await badge.click();
  await expect.element(projectToggle).toHaveAttribute("aria-pressed", "true");

  await screen.getByRole("button", { name: "Group scope" }).click();
  const saved = localStorage.getItem(PROMPT_STASH_STORAGE_KEY);
  expect(saved).toContain('"groupId":"release"');
  writePromptStashStorageForTest(saved ?? "");
  await expect
    .element(screen.getByTestId("scoped-queue"))
    .toHaveTextContent("Shared release prompt");
  await badge.click();
  await expect.element(groupToggle).toHaveAttribute("aria-pressed", "true");
  await act(pressStashShortcut);
  expect(remote.promptRef.current).toBe("Shared release prompt");
  expect(usePromptStashStore.getState().entries.map((entry) => entry.prompt)).toEqual([
    "Separate project prompt",
  ]);

  await act(() =>
    writePromptStashStorageForTest(
      JSON.stringify({
        version: 2,
        state: {
          entries: [
            ...usePromptStashStore.getState().entries,
            {
              id: "legacy-without-project",
              createdAt: "2026-10-01T00:00:00.000Z",
              prompt: "Legacy prompt",
              attachments: [],
              droppedImageNames: [],
            },
          ],
        },
      }),
    ),
  );
  await screen.getByRole("button", { name: /^Open stash\./ }).click();
  await allToggle.click();
  await screen.getByRole("button", { name: "Restore stashed prompt: Legacy prompt" }).click();
  expect(remote.promptRef.current).toBe("Shared release prompt\n\nLegacy prompt");
});

it("moves an edited queued message to the stash and ends the edit", async () => {
  const target = DraftId.make("stash-queued-edit");
  using _draft = {
    [Symbol.dispose]: () => useComposerDraftStore.getState().clearComposerContent(target),
  };
  using _stash = {
    [Symbol.dispose]: () => {
      writePromptStashStorageForTest("");
      removeLocalStorageItem(PROMPT_STASH_STORAGE_KEY);
    },
  };
  const promptRef = { current: "Queued follow-up, edited" };
  const onMovedToStash = vi.fn(async (move: QueuedMessageStashMove) => {
    move.clearComposer();
    return true;
  });
  await using _screen = await render(
    <Harness
      input={queuedEditInput(target, promptRef, { canMoveToStash: true, onMovedToStash })}
    />,
  );

  await act(pressStashShortcut);

  await vi.waitFor(() => {
    expect(usePromptStashStore.getState().entries.map((entry) => entry.prompt)).toEqual([
      "Queued follow-up, edited",
    ]);
  });
  await vi.waitFor(() => expect(promptRef.current).toBe(""));
  expect(onMovedToStash).toHaveBeenCalledTimes(1);
});

it("restores a stashed code fragment with its first-line indentation", async () => {
  const target = DraftId.make("stash-leading-indent");
  using _draft = {
    [Symbol.dispose]: () => useComposerDraftStore.getState().clearComposerContent(target),
  };
  using _stash = {
    [Symbol.dispose]: () => {
      writePromptStashStorageForTest("");
      removeLocalStorageItem(PROMPT_STASH_STORAGE_KEY);
    },
  };
  const original = '    if ready:\n        print("go")';
  const promptRef = { current: original };
  await using _screen = await render(<Harness input={queuedEditInput(target, promptRef)} />);

  await act(pressStashShortcut);
  await vi.waitFor(() => {
    expect(usePromptStashStore.getState().entries.map((entry) => entry.prompt)).toEqual([original]);
  });
  expect(promptRef.current).toBe("");

  await act(pressStashShortcut);
  await vi.waitFor(() => {
    expect(usePromptStashStore.getState().entries).toEqual([]);
  });
  expect(promptRef.current).toBe(original);
});

function RestoreHarness({ input }: { input: StashInput }) {
  const { restoreStashEntryStable, stashQueue } = useComposerStash(input);
  return (
    <button type="button" onClick={() => void restoreStashEntryStable(stashQueue[0]!)}>
      Restore
    </button>
  );
}

it("keeps a stashed prompt in the stash until its images finish saving", async () => {
  const target = DraftId.make("stash-restore-while-saving");
  using _draft = {
    [Symbol.dispose]: () => useComposerDraftStore.getState().clearComposerContent(target),
  };
  using _stash = {
    [Symbol.dispose]: () => {
      writePromptStashStorageForTest("");
      removeLocalStorageItem(PROMPT_STASH_STORAGE_KEY);
    },
  };
  const [screenshot] = hydrateImagesFromPersisted([
    {
      id: "stashed-screenshot",
      name: "screenshot.png",
      mimeType: "image/png",
      sizeBytes: 68,
      dataUrl:
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    },
  ]);
  const read = FileReader.prototype.readAsDataURL;
  const held = Promise.withResolvers<() => void>();
  FileReader.prototype.readAsDataURL = function (blob) {
    FileReader.prototype.readAsDataURL = read;
    held.resolve(() => read.call(this, blob));
  };
  using _reader = {
    [Symbol.dispose]: () => {
      FileReader.prototype.readAsDataURL = read;
    },
  };
  const promptRef = { current: "Look at this screenshot" };
  await using screen = await render(
    <ToastProvider timeout={0}>
      <RestoreHarness
        input={{
          ...queuedEditInput(target, promptRef),
          readAttachmentDraft: () => ({ images: [screenshot!], files: [] }),
        }}
      />
    </ToastProvider>,
  );

  await act(pressStashShortcut);
  const finishReading = await held.promise;
  expect(promptRef.current).toBe("");

  await act(() => {
    screen.container.querySelector("button")!.click();
  });

  expect(usePromptStashStore.getState().entries.map((stashed) => stashed.prompt)).toEqual([
    "Look at this screenshot",
  ]);
  expect(promptRef.current).toBe("");
  await vi.waitFor(() => {
    expect(document.body.textContent).toContain("Restore this prompt once its images are saved.");
  });

  finishReading();
  await vi.waitFor(() => {
    expect(usePromptStashStore.getState().entries[0]?.attachments.map((image) => image.id)).toEqual(
      ["stashed-screenshot"],
    );
  });
  await act(() => {
    screen.container.querySelector("button")!.click();
  });

  await vi.waitFor(() => {
    expect(usePromptStashStore.getState().entries).toEqual([]);
  });
  expect(promptRef.current).toBe("Look at this screenshot");
  expect(
    useComposerDraftStore
      .getState()
      .getComposerDraft(target)
      ?.images.map((image) => image.id),
  ).toEqual(["stashed-screenshot"]);
});

it.each(["menu button", "stash shortcut"] as const)(
  "keeps a stashed thread mention from an unlinked environment when using the %s",
  async (method) => {
    const target = DraftId.make("stash-restore-foreign-thread");
    using _draft = {
      [Symbol.dispose]: () => useComposerDraftStore.getState().clearComposerContent(target),
    };
    using _stash = {
      [Symbol.dispose]: () => {
        writePromptStashStorageForTest("");
        removeLocalStorageItem(PROMPT_STASH_STORAGE_KEY);
      },
    };
    const foreignThread = {
      version: 1 as const,
      kind: "thread" as const,
      contextId: toKindScopedComposerContextId("thread", "foreign"),
      label: "Foreign thread",
      title: "Foreign thread",
      environmentId: EnvironmentId.make("other-env"),
      threadId: ThreadId.make("foreign-thread"),
    };
    const promptRef = { current: "Compare with the other thread" };
    const importContextRecords = vi.fn(() => new Map());
    await using screen = await render(
      <ToastProvider timeout={0}>
        <RestoreHarness
          input={{
            ...queuedEditInput(target, promptRef),
            composerThreadContexts: [foreignThread],
            importContextRecords,
          }}
        />
      </ToastProvider>,
    );

    await act(pressStashShortcut);
    await vi.waitFor(() => expect(promptRef.current).toBe(""));

    if (method === "menu button") {
      await act(() => {
        screen.container.querySelector("button")!.click();
      });
    } else {
      await act(pressStashShortcut);
    }

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain(
        "Stashed thread mentions belong to another environment",
      );
    });
    expect(usePromptStashStore.getState().entries.map((stashed) => stashed.prompt)).toEqual([
      "Compare with the other thread",
    ]);
    expect(promptRef.current).toBe("");
    expect(importContextRecords).not.toHaveBeenCalled();
  },
);

it("leaves the composer draft alone on Mod+S while a file editor outside the composer has focus", async () => {
  const target = DraftId.make("stash-outside-editor");
  using _draft = {
    [Symbol.dispose]: () => useComposerDraftStore.getState().clearComposerContent(target),
  };
  using _stash = {
    [Symbol.dispose]: () => {
      writePromptStashStorageForTest("");
      removeLocalStorageItem(PROMPT_STASH_STORAGE_KEY);
    },
  };
  const promptRef = { current: "Draft in composer" };
  await using screen = await render(<Harness input={queuedEditInput(target, promptRef)} />);
  // The file editor is a contenteditable inside a shadow root, so its key events target the host.
  const host = document.createElement("diffs-container");
  const editor = document.createElement("div");
  editor.contentEditable = "true";
  host.attachShadow({ mode: "open" }).append(editor);
  screen.container.append(host);
  editor.focus();

  const mod = isMacPlatform(navigator.platform) ? { metaKey: true } : { ctrlKey: true };
  const event = new KeyboardEvent("keydown", {
    key: "s",
    ...mod,
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  await act(() => {
    editor.dispatchEvent(event);
  });
  expect(event.defaultPrevented).toBe(true);

  promptRef.current = "Draft stashed from the composer";
  await act(pressStashShortcut);
  await vi.waitFor(() => {
    expect(usePromptStashStore.getState().entries.map((entry) => entry.prompt)).toEqual([
      "Draft stashed from the composer",
    ]);
  });
});
