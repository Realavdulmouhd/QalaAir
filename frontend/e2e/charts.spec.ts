import { expect, test } from "@playwright/test";

// The seed leaves 2025-02-10 as a measured day with no measured neighbour, and 2025-02-20/21 as a
// pair, which gives the 1-day hindcast a single point (target 2025-02-21) with its own interval.

test("an isolated measured day is drawn as a dot", async ({ page }) => {
  await page.goto("/stations");
  await page.getByRole("link", { name: "Almaty-8876" }).click();
  const chart = page.getByRole("img", { name: /PM2.5 daily/ });
  const dots = chart.locator("circle.chart__dot");
  await expect(dots.first()).toBeAttached();
  expect(await dots.count()).toBeGreaterThanOrEqual(1);
  await expect(dots.first()).toHaveAttribute("r", "2");
  expect((await dots.first().boundingBox())!.width).toBeGreaterThan(0);
});

test("a one-day forecast interval has a visible width", async ({ page }) => {
  await page.goto("/forecast?model=lightgbm&h=1");
  const chart = page.getByRole("img", { name: /hindcast/ });
  const day = chart.locator("rect.chart__band-day");
  await expect(day.first()).toBeAttached();
  expect((await day.first().boundingBox())!.width).toBeGreaterThanOrEqual(1.9);
  await expect(chart.locator("[data-series=obs] circle.chart__dot").first()).toBeAttached();
});

test("the unit label sits above the plot", async ({ page }) => {
  await page.goto("/forecast");
  const unit = page.locator(".chart__unit").first();
  const plot = page.getByRole("img", { name: /hindcast/ });
  await expect(unit).toHaveText("µg/m³");
  expect((await unit.boundingBox())!.y + (await unit.boundingBox())!.height).toBeLessThanOrEqual((await plot.boundingBox())!.y + 0.5);
});

test("forecast and measurement differ by dash and marker, not by colour alone", async ({ page }) => {
  await page.goto("/forecast");
  const legend = page.locator(".chart__legend").first();
  const measured = legend.locator("span", { hasText: "Measured daily mean" }).locator("svg");
  const forecast = legend.locator("span", { hasText: "forecast" }).locator("svg");
  await expect(measured.locator("line")).not.toHaveAttribute("stroke-dasharray", /.+/);
  await expect(forecast.locator("line")).toHaveAttribute("stroke-dasharray", "5 3");
  await expect(measured.locator("circle")).toHaveCount(1);
  await expect(forecast.locator("rect")).toHaveCount(1);
});
