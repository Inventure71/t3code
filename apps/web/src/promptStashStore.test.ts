import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { removeLocalStorageItem } from "./hooks/useLocalStorage";
import { createMemoryStorage } from "./lib/storage";

import {
  PROMPT_STASH_STORAGE_KEY,
  MAX_STASH_ENTRY_ATTACHMENT_CHARS,
  entriesForProject,
  entriesForStashScope,
  mergeLegacyStashes,
  partitionStashAttachments,
  usePromptStashStore,
  writePromptStashStorageForTest,
  type PromptStashEntry,
} from "./promptStashStore";

function makeEntry(input: {
  id: string;
  prompt?: string;
  attachmentChars?: number;
}): PromptStashEntry {
  return {
    id: input.id,
    createdAt: "2026-07-24T12:00:00.000Z",
    prompt: input.prompt ?? `prompt ${input.id}`,
    attachments:
      input.attachmentChars !== undefined
        ? [
            {
              id: `${input.id}-img`,
              name: "shot.png",
              mimeType: "image/png",
              sizeBytes: input.attachmentChars,
              dataUrl: "x".repeat(input.attachmentChars),
            },
          ]
        : [],
    droppedImageNames: [],
  };
}

function resetPromptStashStore() {
  usePromptStashStore.setState({ entries: [] });
  writePromptStashStorageForTest("");
  removeLocalStorageItem(PROMPT_STASH_STORAGE_KEY);
}

describe("partitionStashAttachments", () => {
  it("keeps attachments within the budget and reports dropped names in order", () => {
    const small = {
      id: "a",
      name: "small.png",
      mimeType: "image/png",
      sizeBytes: 10,
      dataUrl: "x".repeat(10),
    };
    const huge = {
      id: "b",
      name: "huge.png",
      mimeType: "image/png",
      sizeBytes: MAX_STASH_ENTRY_ATTACHMENT_CHARS,
      dataUrl: "x".repeat(MAX_STASH_ENTRY_ATTACHMENT_CHARS),
    };
    const alsoSmall = {
      id: "c",
      name: "also-small.png",
      mimeType: "image/png",
      sizeBytes: 10,
      dataUrl: "x".repeat(10),
    };
    const { kept, droppedNames } = partitionStashAttachments([small, huge, alsoSmall]);
    expect(kept.map((attachment) => attachment.id)).toEqual(["a", "c"]);
    expect(droppedNames).toEqual(["huge.png"]);
  });
});

describe("promptStashStore", () => {
  beforeEach(() => {
    resetPromptStashStore();
  });

  afterEach(() => {
    resetPromptStashStore();
  });

  // regression: #4787 stashed prompts were lost when switching providers
  it("distinguishes a memory-only write (written, not durable) from a failed one", () => {
    const store = usePromptStashStore.getState();
    const result = store.stashEntry(makeEntry({ id: "memory-only" }));
    expect(result.written).toBe(true);
    expect(result.durable).toBe(false);
    expect(usePromptStashStore.getState().entries.map((entry) => entry.id)).toEqual([
      "memory-only",
    ]);
  });

  it("keeps saved projects separate while preserving stashes without project metadata", () => {
    writePromptStashStorageForTest(
      JSON.stringify({
        version: 2,
        state: {
          entries: [
            { ...makeEntry({ id: "local-project" }), projectKey: "local:project" },
            { ...makeEntry({ id: "remote-project" }), projectKey: "remote:project" },
            { ...makeEntry({ id: "without-project" }), projectKey: null },
            makeEntry({ id: "legacy" }),
          ],
        },
      }),
    );
    const { entries } = usePromptStashStore.getState();
    expect(entriesForProject(entries, "local:project").map(({ id }) => id)).toEqual([
      "local-project",
      "legacy",
    ]);
    expect(entriesForProject(entries, "remote:project").map(({ id }) => id)).toEqual([
      "remote-project",
      "legacy",
    ]);
    expect(entriesForProject(entries, null).map(({ id }) => id)).toEqual([
      "without-project",
      "legacy",
    ]);
  });

  it("scopes by cross-environment group identity and retains historical images in All stashes", () => {
    const savedOnMac = {
      ...makeEntry({ id: "mac", attachmentChars: 20 }),
      projectKey: "mac:code",
      groupId: "release",
    };
    const savedOnPc = { ...makeEntry({ id: "pc" }), projectKey: "pc:other", groupId: "release" };
    const unrelated = { ...makeEntry({ id: "other" }), groupId: "another-release" };
    const withoutProject = { ...makeEntry({ id: "no-project" }), projectKey: null };
    const entries = [savedOnMac, savedOnPc, unrelated, withoutProject];
    writePromptStashStorageForTest(JSON.stringify({ version: 2, state: { entries } }));
    const saved = usePromptStashStore.getState().entries;
    expect(entriesForStashScope(saved, "group", "pc:other", "release")).toEqual([
      savedOnMac,
      savedOnPc,
    ]);
    expect(entriesForStashScope(saved, "group", "mac:code", undefined)).toEqual([
      savedOnMac,
      unrelated,
    ]);
    expect(entriesForStashScope(saved, "group", null, undefined)).toEqual([
      withoutProject,
      unrelated,
    ]);
    expect(entriesForStashScope(saved, "all", null, undefined)).toEqual(entries);
  });

  it("merges provider-scoped legacy entries with their images and deduplicates stable IDs", () => {
    const historical = makeEntry({ id: "v1", attachmentChars: 20 });
    const current = { ...makeEntry({ id: "stable" }), projectKey: "local:project" };
    expect(
      mergeLegacyStashes([current], {
        state: {
          queuesByScopeKey: { "provider:codex": [historical, makeEntry({ id: "stable" })] },
        },
      }),
    ).toEqual([current, historical]);
  });

  it("loads legacy stashes when the current storage key does not exist yet", async () => {
    const sharedStorage = createMemoryStorage();
    const historical = makeEntry({ id: "legacy", attachmentChars: 20 });
    sharedStorage.setItem(
      "t3code:prompt-stash:v1",
      JSON.stringify({ state: { queuesByScopeKey: { "provider:codex": [historical] } } }),
    );
    vi.stubGlobal("localStorage", sharedStorage);
    vi.resetModules();
    try {
      const { usePromptStashStore: store } = await import("./promptStashStore");
      expect(store.getState().entries).toEqual([historical]);
      store.getState().stashEntry(makeEntry({ id: "current" }));
      expect(store.getState().entries).toEqual([makeEntry({ id: "current" }), historical]);
      expect(sharedStorage.getItem("t3code:prompt-stash:v1")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it("takeEntry returns images and drop metadata finalized after a menu snapshot", () => {
    const store = usePromptStashStore.getState();
    store.stashEntry({ ...makeEntry({ id: "pending-restore" }), pendingImageCount: 1 });
    const menuSnapshot = usePromptStashStore.getState().entries[0];
    expect(menuSnapshot?.attachments).toEqual([]);
    store.stashEntry(makeEntry({ id: "stashed-while-encoding" }));
    expect(
      usePromptStashStore.getState().entries.find((entry) => entry.id === "pending-restore")
        ?.pendingImageCount,
    ).toBe(1);

    store.finalizeEntryImages("pending-restore", {
      attachments: [
        {
          id: "img-finalized",
          name: "finalized.webp",
          mimeType: "image/webp",
          sizeBytes: 12,
          dataUrl: "data:image/webp;base64,BBBB",
        },
      ],
      droppedImageNames: ["too-large.png"],
      unreadableImageNames: ["unreadable.png"],
    });

    const { entry: taken } = store.takeEntry("pending-restore");
    expect(taken).not.toBe(menuSnapshot);
    expect(taken).toMatchObject({
      attachments: [
        {
          id: "img-finalized",
          name: "finalized.webp",
        },
      ],
      droppedImageNames: ["too-large.png"],
      unreadableImageNames: ["unreadable.png"],
      pendingImageCount: 0,
    });
  });

  // regression: #35010 stashing in one tab erased what another tab stashed after it loaded
  it("keeps an entry another tab stashed after this tab loaded", async () => {
    const sharedStorage = createMemoryStorage();
    vi.stubGlobal("localStorage", sharedStorage);
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    try {
      const thisTab = await import("./promptStashStore");
      sharedStorage.setItem(
        PROMPT_STASH_STORAGE_KEY,
        JSON.stringify({ version: 2, state: { entries: [makeEntry({ id: "other-tab" })] } }),
      );
      window.dispatchEvent(Object.assign(new Event("storage"), { key: PROMPT_STASH_STORAGE_KEY }));

      thisTab.usePromptStashStore.getState().stashEntry(makeEntry({ id: "this-tab" }));

      const saved = JSON.parse(sharedStorage.getItem(PROMPT_STASH_STORAGE_KEY) as string);
      expect(saved.state.entries.map((entry: PromptStashEntry) => entry.id)).toEqual([
        "this-tab",
        "other-tab",
      ]);

      thisTab.usePromptStashStore.getState().stashEntry({
        ...makeEntry({ id: "encoding-image" }),
        pendingImageCount: 1,
      });
      vi.resetModules();
      const secondTab = await import("./promptStashStore");
      const finalized = makeEntry({ id: "encoding-image", attachmentChars: 12 }).attachments;
      thisTab.usePromptStashStore.getState().finalizeEntryImages("encoding-image", {
        attachments: finalized,
        droppedImageNames: [],
        unreadableImageNames: [],
      });
      secondTab.usePromptStashStore.getState().stashEntry(makeEntry({ id: "second-tab-new" }));
      const afterFinalization = JSON.parse(
        sharedStorage.getItem(PROMPT_STASH_STORAGE_KEY) as string,
      );
      expect(
        afterFinalization.state.entries.find(
          (entry: PromptStashEntry) => entry.id === "encoding-image",
        )?.attachments,
      ).toEqual(finalized);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it("drops entries another tab cleared from storage but keeps them when storage cannot be read", async () => {
    const sharedStorage = createMemoryStorage();
    vi.stubGlobal("localStorage", sharedStorage);
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    try {
      const thisTab = await import("./promptStashStore");
      thisTab.usePromptStashStore.getState().stashEntry(makeEntry({ id: "kept" }));
      const getItem = vi.spyOn(sharedStorage, "getItem").mockImplementation(() => {
        throw new DOMException("denied", "SecurityError");
      });
      window.dispatchEvent(Object.assign(new Event("storage"), { key: PROMPT_STASH_STORAGE_KEY }));
      expect(thisTab.usePromptStashStore.getState().entries.map((entry) => entry.id)).toEqual([
        "kept",
      ]);
      getItem.mockRestore();

      sharedStorage.removeItem(PROMPT_STASH_STORAGE_KEY);
      window.dispatchEvent(Object.assign(new Event("storage"), { key: null }));
      expect(thisTab.usePromptStashStore.getState().entries).toEqual([]);

      thisTab.usePromptStashStore.getState().stashEntry(makeEntry({ id: "new" }));
      const saved = JSON.parse(sharedStorage.getItem(PROMPT_STASH_STORAGE_KEY) as string);
      expect(saved.state.entries.map((entry: PromptStashEntry) => entry.id)).toEqual(["new"]);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});

describe("prompt stash context records", () => {
  it("restores the records behind a persisted prompt's chips", () => {
    const records = [
      {
        version: 1 as const,
        contextId: "ctx-1" as never,
        kind: "terminal" as const,
        label: "Terminal 1 line 4",
        terminalId: "default",
        terminalLabel: "Terminal 1",
        lineStart: 4,
        lineEnd: 4,
        text: "boom",
      },
    ];
    writePromptStashStorageForTest(
      JSON.stringify({
        version: 2,
        state: {
          entries: [
            {
              id: "entry-records",
              createdAt: "2026-01-01T00:00:00.000Z",
              prompt: "see [Terminal 1 line 4](t3-context://v1/terminal/ctx-1)",
              attachments: [],
              droppedImageNames: [],
              records,
            },
          ],
        },
      }),
    );
    const taken = usePromptStashStore.getState().takeEntry("entry-records");
    expect(taken.entry?.records).toEqual(records);
  });
});
