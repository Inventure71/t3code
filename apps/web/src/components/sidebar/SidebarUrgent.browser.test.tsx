import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS, RuntimeRequestId, TurnItemId } from "@t3tools/contracts";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  updateFakeThreadShell,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- Enables the private Mac frontend options in the browser fixture.
vi.mock("~/customMacFrontend", () => ({ isCustomMacFrontend: true }));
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

it("lists waiting questions and secure requests until they resolve, independently of opening a thread", async () => {
  const home = threadWithHistory("home", 1);
  const question = threadWithHistory("question", 1);
  const secret = threadWithHistory("secret", 1);
  const approval = threadWithHistory("approval", 1);
  const group = { id: "delivery", name: "Delivery" };
  const makeRequest = (id: string) => ({
    id: RuntimeRequestId.make(id),
    kind: "user_input" as const,
    createdAt: DateTime.makeUnsafe("2026-03-17T20:12:28.000Z"),
  });
  const questionRequest = makeRequest("open-question");
  const secretRequest = { ...makeRequest("secret-card"), userOnly: true, blocking: true };
  using _environment = installFakeEnvironment(
    [
      home,
      { ...question, shell: { group } },
      {
        ...secret,
        items: [
          ...secret.items,
          {
            ...secret.items.find((item) => item.type === "user_message")!,
            id: TurnItemId.make(secretRequest.id),
            type: "secret_request",
            ordinal: 2,
            status: "waiting",
            completedAt: null,
            label: "Fixture access key",
            reason: "A test-only secure prompt.",
            secretStatus: "pending",
          },
        ],
        shell: { pendingRuntimeRequest: secretRequest },
      },
      {
        ...approval,
        shell: { pendingRuntimeRequest: { ...makeRequest("approval"), kind: "command" } },
      },
    ],
    { acceptCommands: true, settings: { threadGroupsEnabled: true } },
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${home.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  const urgent = page.getByRole("region", { name: "Needs you" });
  await expect
    .element(urgent.getByRole("button", { name: "Question · " + secret.title }))
    .toBeVisible();
  expect(urgent.element().closest('[data-slot="scroll-area-viewport"]')).toBeNull();
  const search = page.getByRole("combobox", { name: "Search threads" });
  await search.fill("unmatched search");
  await expect
    .element(urgent.getByRole("button", { name: "Question · " + secret.title }))
    .toBeVisible();
  await search.fill("");
  await expect
    .element(urgent.getByRole("button", { name: "Approval · " + approval.title }))
    .toBeVisible();
  await urgent.getByRole("button", { name: "Approval · " + approval.title }).click();
  expect(router.state.location.state.nowForYou).toMatchObject({ kind: "approval" });
  await updateFakeThreadShell(approval.id, { pendingRuntimeRequest: null });

  await updateFakeThreadShell(question.id, { pendingRuntimeRequest: questionRequest });
  const questionRow = urgent.getByRole("button", { name: "Question · " + question.title });
  await expect.element(questionRow).toBeVisible();
  const questionPill = page.getByRole("button", { name: new RegExp(`^${question.title},`) });
  await expect.element(questionPill).toHaveClass("before:border-error-foreground");
  await questionRow.click();
  await expect.element(page.getByRole("heading", { name: question.title })).toBeVisible();
  expect(router.state.location.state.nowForYou).toMatchObject({
    kind: "input",
    requestId: questionRequest.id,
  });
  await expect.element(questionRow).toBeVisible();

  await updateFakeThreadShell(question.id, { pendingRuntimeRequest: null });
  await expect.element(questionRow).not.toBeInTheDocument();
  await expect.element(questionPill).not.toHaveClass("before:border-error-foreground");
  await urgent.getByRole("button", { name: "Question · " + secret.title }).click();
  await expect.element(page.getByText("Fixture access key", { exact: true })).toBeVisible();
  expect(router.state.location.state.nowForYou).toMatchObject({
    kind: "input",
    requestId: secretRequest.id,
  });
  await updateFakeThreadShell(secret.id, { pendingRuntimeRequest: null });
  await expect.element(urgent).not.toBeInTheDocument();
});
