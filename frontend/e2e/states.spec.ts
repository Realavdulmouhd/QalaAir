import { expect, test } from "@playwright/test";

// Every widget is in one of five states: loading, ready, partial, stale or error. The seed's data
// ends on 30 June 2025, so live widgets are stale by design.

test("loading: the first bytes of a page hold a labelled loading box for each slow widget", async ({ request }) => {
  const html = await (await request.get("/dashboard/historical")).text();
  // The server streams the loading box first and the finished widget after it in the same response.
  const loading = html.indexOf('data-state="loading"');
  const ready = html.indexOf('data-state="ready"');
  expect(loading).toBeGreaterThan(-1);
  expect(ready).toBeGreaterThan(loading);
  expect(html).toMatch(/data-state="loading"[^>]*aria-busy="true"/);
});

test("ready: a widget with all its data shows no notice", async ({ page }) => {
  await page.goto("/dashboard/historical");
  const w = page.locator('.widget[data-state="ready"]').first();
  await expect(w).toBeVisible();
  await expect(w.locator(".notice")).toHaveCount(0);
  await expect(w.locator(".chart__plot")).toHaveAttribute("data-ready", "true");
});

test("stale: old data says how old it is and gives the time of the last good reading", async ({ page }) => {
  await page.goto("/dashboard/live");
  const w = page.locator('.widget[data-state="stale"]').first();
  await expect(w).toBeVisible();
  await expect(w.locator("[data-freshness=stale]").first()).toHaveText(/^Stale, \d+ months old$/);
  await expect(w.locator(".notice--stale")).toContainText("The last good reading is from");
  // The time zone is stated once, in the page lede, not on every time.
  await expect(page.locator(".lede")).toContainText("UTC+5");
  await expect(w).not.toContainText("UTC+5");
});

test("partial: a missing part is named in words, never as a zero or a bare dash", async ({ page }) => {
  await page.goto("/dashboard/live?p=pm10");
  const w = page.locator('.widget[data-state="partial"], .widget:has(.notice--partial)').first();
  await expect(w.locator(".notice--partial")).toContainText("The reference monitor does not report PM10");
  await page.goto("/");
  const table = page.getByTestId("latest-table");
  const pm10 = await table.locator("tbody tr").first().locator("td").nth(3).innerText();
  expect(pm10).toBe("not reported");
  const cells = await table.locator("td").allInnerTexts();
  expect(cells.filter((c) => /^\s*[-\u2013\u2014]\s*$/.test(c))).toEqual([]);
});

test("error: with the API down every widget says so in words, and the page still renders", async ({ browser }) => {
  const down = process.env.E2E_API_DOWN_URL;
  test.skip(!down, "needs a web server pointed at a closed API port (CI starts one)");
  const page = await browser.newPage({ baseURL: down });
  const r = await page.goto("/dashboard/overview");
  expect(r?.status()).toBe(200);
  await expect(page.locator("h1")).toHaveText("Overview");
  const errors = page.locator('[data-state="error"]');
  expect(await errors.count()).toBeGreaterThan(1);
  await expect(errors.first()).toContainText("The API could not be reached.");
  await expect(errors.first()).toContainText("Nothing is shown in its place");
  // No number is shown where data is missing.
  await expect(page.getByTestId("snapshot-value")).toHaveCount(0);
  await page.goto("/");
  await expect(page.locator(".snapshot[data-state=error]")).toContainText("The API could not be reached.");
  await page.close();
});

test("low-cost sensors are marked and never feed the headline value", async ({ page }) => {
  await page.goto("/");
  const snap = page.getByTestId("snapshot");
  await expect(snap).toContainText("Almaty-8876");
  await expect(snap).not.toContainText("Test sensor");
  const low = page.getByTestId("latest-table").locator("tbody tr").filter({ hasText: "Test sensor 01" });
  await expect(low.locator(".badge--lowcost")).toHaveText("Low-cost, uncorrected");
});
