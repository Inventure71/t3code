import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { forecast, hour } from "./forecast";
import { QuotaChart } from "./QuotaChart";

it("shows actual history without a prediction and inspects earlier weeks", async () => {
  const reset = Date.UTC(2026, 11, 21, 8);
  const point = (h: number, left: number, end = reset) => ({
    time: reset - h * hour,
    id: String(h),
    series: "test",
    kind: "limit" as const,
    left,
    reset: end,
    duration: 168 * hour,
  });
  const current = point(50, 45);
  const data = forecast(
    current,
    [
      point(51, 46),
      point(52, 48),
      point(53, 50),
      point(54, 52),
      point(56, 53),
      point(65, 59),
      point(97, 75),
      point(100, 77),
      point(101, 78),
      point(102, 80),
      point(205, 12, reset - 168 * hour),
    ],
    current.time,
  );
  await using screen = await render(
    <div className="dark max-w-[390px] bg-background p-3 text-foreground">
      <QuotaChart periods={data.periods} rate={data.rate} />
    </div>,
  );
  const slider = screen.getByRole("slider");
  await expect.element(screen.getByText("45% left")).toBeVisible();
  await expect.element(screen.getByText("Projection")).toBeVisible();
  await slider.click();
  await userEvent.keyboard("{Home}");
  await expect.element(screen.getByText("80% left")).toBeVisible();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(screen.getByText("78% left")).toBeVisible();
  await userEvent.keyboard("{End}");
  await expect.element(screen.getByText(/^Est\./)).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByText("45% left")).toBeVisible();

  await screen.getByRole("button", { name: "24h" }).click();
  await expect.element(screen.getByRole("button", { name: "Full period" })).toBeVisible();
  await screen.getByRole("button", { name: "Previous period" }).click();
  await expect.element(screen.getByText("12% left")).toBeVisible();
  expect(screen.getByText("Projection").query()).toBeNull();
  await screen.getByRole("button", { name: "Next period" }).click();
  await expect.element(screen.getByText("45% left")).toBeVisible();
});
