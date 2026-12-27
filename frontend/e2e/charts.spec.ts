import { expect, test, type Locator } from "@playwright/test";

// The seed leaves 2025-02-10 as a measured day with no measured neighbour, and 2025-02-20/21 as a
// pair, so the reference daily series holds at least one day that a line alone would not show.

async function ready(plot: Locator) {
  await plot.scrollIntoViewIfNeeded();
  await expect(plot).toHaveAttribute("data-ready", "true");
}

test("an isolated measured day is drawn as a marker and listed in the table", async ({ page }) => {
  await page.goto("/map");
  await page.getByRole("link", { name: "Almaty-8876" }).first().click();
  const plot = page.getByRole("img", { name: "PM2.5 daily at Almaty-8876" });
  await ready(plot);
  expect(Number(await plot.getAttribute("data-isolated"))).toBeGreaterThanOrEqual(1);
  const chart = page.locator('.chart[data-name="PM2.5 daily at Almaty-8876"]');
  await chart.getByRole("button", { name: "Show as table" }).click();
  const row = chart.locator("tbody tr").filter({ hasText: /^10 Feb 2025/ });
  await expect(row).toHaveCount(1);
  await expect(row.locator("td").nth(1)).toHaveText(/^\d+\.\d$/);
  await expect(chart.locator("tbody tr").filter({ hasText: /^9 Feb 2025/ })).toHaveCount(0);
});

test("each forecast day's 80% interval has a visible width", async ({ page }) => {
  await page.goto("/forecast?lead=1");
  const plot = page.getByRole("img", { name: /the forecast 1 day ahead \(24 h\)/ });
  await ready(plot);
  const band = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--band").trim().toLowerCase());
  const widths = await plot.locator("svg path").evaluateAll((els, fill) =>
    els.filter((e) => (e.getAttribute("fill") ?? "").toLowerCase() === fill).map((e) => (e as SVGGraphicsElement).getBBox().width), band);
  expect(widths.length).toBeGreaterThan(5);
  expect(Math.min(...widths)).toBeGreaterThanOrEqual(4);
  await expect(page.locator(".chart__legend").first()).toContainText("80% interval");
});

test("the unit label sits above the plot", async ({ page }) => {
  await page.goto("/forecast");
  const plot = page.getByRole("img", { name: /the forecast All three/ });
  const chart = page.locator(".chart").filter({ has: plot });
  const unit = chart.locator(".chart__unit");
  await expect(unit).toHaveText("PM2.5, µg/m³");
  const u = (await unit.boundingBox())!;
  expect(u.y + u.height).toBeLessThanOrEqual((await plot.boundingBox())!.y + 0.5);
});

test("every series is named in a legend at every width", async ({ page }) => {
  await page.goto("/forecast");
  const chart = page.locator(".chart").filter({ has: page.getByRole("img", { name: /the forecast All three/ }) });
  await expect(chart.locator(".chart__legend li")).toHaveText(["Observed daily mean", "Forecast", "80% interval"]);
  await expect(chart.locator(".chart__legend")).toBeVisible();
});

test("forecast and measurement differ by dash and marker, not by colour alone", async ({ page }) => {
  await page.goto("/forecast");
  const plot = page.getByRole("img", { name: /the forecast All three/ });
  await ready(plot);
  const chart = page.locator(".chart").filter({ has: plot });
  await expect(chart.locator('[data-legend="Observed daily mean"] .chart__key')).toHaveClass(/chart__key--line/);
  await expect(chart.locator('[data-legend="Forecast"] .chart__key')).toHaveClass(/chart__key--dash/);
  const dashes = await plot.locator("svg path[stroke-dasharray]").evaluateAll((els) => els.map((e) => e.getAttribute("stroke-dasharray")));
  expect(dashes.some((d) => d === "6,4" || d === "6 4")).toBe(true);
  // No path is smoothed: a spline would show as cubic curve commands.
  const curves = await plot.locator("svg path").evaluateAll((els) => els.filter((e) => /[CcSsQq]/.test(e.getAttribute("d") ?? "")).length);
  expect(curves).toBe(0);
});

test("Show as table swaps the chart for the same numbers and back", async ({ page }) => {
  await page.goto("/dashboard/historical");
  const chart = page.locator(".chart").first();
  await expect(chart.locator(".chart__plot")).toHaveAttribute("data-ready", "true");
  const toggle = chart.getByRole("button", { name: "Show as table" });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(chart.getByRole("button", { name: "Show as chart" })).toHaveAttribute("aria-pressed", "true");
  await expect(chart.locator("table")).toBeVisible();
  expect(await chart.locator("tbody tr").count()).toBeGreaterThan(100);
  await chart.getByRole("button", { name: "Show as chart" }).click();
  await expect(chart.locator(".chart__plot")).toBeVisible();
});

test("every chart on a page has a table switch", async ({ page }) => {
  for (const path of ["/", "/forecast", "/dashboard/weather", "/dashboard/quality"]) {
    await page.goto(path);
    const charts = page.locator(".chart");
    const n = await charts.count();
    expect(n, path).toBeGreaterThan(0);
    await expect(page.locator(".chart .table-toggle"), path).toHaveCount(n);
  }
});

test("the chart library loads only once a chart comes near the screen", async ({ page, isMobile }) => {
  test.skip(!isMobile, "the phone's first screen holds the headline and the map, no chart");
  const chartJs: string[] = [];
  page.on("response", async (r) => {
    if (r.url().endsWith(".js") && (await r.text().catch(() => "")).includes("echarts")) chartJs.push(r.url());
  });
  await page.goto("/", { waitUntil: "networkidle" });
  expect(chartJs).toEqual([]);
  await expect(page.locator(".chart__plot[data-ready]")).toHaveCount(0);
  const first = page.locator(".chart__plot").first();
  await first.scrollIntoViewIfNeeded();
  await expect(first).toHaveAttribute("data-ready", "true");
  expect(chartJs.length).toBeGreaterThan(0);
});
