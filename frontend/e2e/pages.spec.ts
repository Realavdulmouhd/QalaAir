// These tests run against the synthetic data set from backend/scripts/seed_e2e.py.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PAGES = ["/", "/map", "/stations", "/forecast", "/weather", "/anomalies", "/quality", "/status", "/sources"];

for (const path of PAGES) {
  test(`${path} renders, has one h1, and passes axe (WCAG 2.2 AA)`, async ({ page }) => {
    const res = await page.goto(path, { waitUntil: "load" });
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveCount(1);
    const scan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .exclude(".maplibregl-canvas") // WebGL canvas: map content is also in the station table
      .analyze();
    expect(scan.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
}

test("stale data is labelled with its date, and no forecast is issued from it", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /^Last reading: / })).toBeVisible();
  await page.goto("/forecast");
  await expect(page.getByText("No forecast is issued.")).toBeVisible();
});

test("every station row links to a station page with a series", async ({ page }) => {
  await page.goto("/stations");
  const rows = page.locator("tbody tr");
  expect(await rows.count()).toBeGreaterThan(30);
  await page.getByRole("link", { name: "Almaty-8876" }).click();
  await expect(page.locator("h1")).toHaveText("Almaty-8876");
  await expect(page.getByRole("img", { name: /PM2.5 daily/ })).toBeVisible();
});

test("forecast model switch changes the highlighted row", async ({ page }) => {
  await page.goto("/forecast?model=random_forest&h=2");
  await expect(page.getByRole("heading", { name: "Scores, 2-day lead, test period" })).toBeVisible();
  await expect(page.locator("tr.is-selected")).toContainText("Random forest");
});

test("unknown station gives 404 page, not a crash", async ({ page }) => {
  const r = await page.goto("/stations/99999999");
  expect(r?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("chart tooltip appears on hover (desktop)", async ({ page, isMobile }) => {
  test.skip(isMobile, "hover only");
  await page.goto("/forecast");
  const svg = page.getByRole("img", { name: /hindcast/ });
  await svg.scrollIntoViewIfNeeded();
  const box = (await svg.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 5 });
  await expect(page.locator(".tooltip")).toContainText("Measured daily mean");
});
