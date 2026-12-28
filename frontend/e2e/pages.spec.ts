// These tests run against the synthetic data set from backend/scripts/seed_e2e.py.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { ABOUT } from "../src/content/about";

const SECTIONS = ["overview", "live", "map", "forecasting", "historical", "pollution", "weather", "anomalies", "quality", "methodology"];
const PAGES = [
  "/", "/history", "/map", "/forecast", "/method", "/method/quality", "/method/anomalies", "/method/weather",
  "/method/status", "/method/about", "/ru", "/ru/forecast", "/kk", "/kk/history",
  ...SECTIONS.map((s) => `/dashboard/${s}`), "/ru/dashboard/weather", "/kk/dashboard/quality",
];

for (const path of PAGES) {
  test(`${path} renders, has one h1, and passes axe (WCAG 2.2 AA)`, async ({ page }) => {
    const res = await page.goto(path, { waitUntil: "load" });
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveCount(1);
    const scan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .exclude(".maplibregl-canvas") // WebGL canvas: every marker is also a button and a table row
      .analyze();
    expect(scan.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
}

test("the hero snapshot takes its time and value from the data", async ({ page }) => {
  await page.goto("/");
  const snap = page.getByTestId("snapshot");
  // The seed's last reading is 2025-06-30 23:00 UTC, which is 1 July 04:00 in Almaty, and its value is 0.0.
  await expect(snap.getByTestId("snapshot-value")).toHaveText("0.0");
  await expect(snap).toContainText("1 Jul 2025, 04:00");
  await expect(snap).toContainText("Almaty-8876");
  await expect(snap).toContainText("OpenAQ archive (AWS)");
});

test("old data is labelled, and no forecast is issued from it", async ({ page }) => {
  await page.goto("/");
  const snap = page.getByTestId("snapshot");
  await expect(snap.locator("[data-freshness]")).toHaveAttribute("data-freshness", "stale");
  await expect(snap.locator(".badge")).toHaveText(/^Stale, \d+ months old$/);
  await expect(snap).toContainText("Not today's air. QalaAir holds no newer reading from this monitor than 1 Jul 2025, 04:00.");
  await page.goto("/forecast");
  await expect(page.getByText("No forecast issued.")).toBeVisible();
  await expect(page.getByTestId("forecast-facts")).toContainText("1 Jul 2025, 04:00");
  await expect(page.locator("[data-kind=operational]")).toHaveCount(0);
});

test("a station row on the map page leads to a station page with a series", async ({ page }) => {
  await page.goto("/map");
  expect(await page.locator("table tbody tr").count()).toBeGreaterThan(30);
  await page.getByRole("link", { name: "Almaty-8876" }).first().click();
  await expect(page.locator("h1")).toHaveText("Almaty-8876");
  await expect(page.getByRole("img", { name: "PM2.5 daily at Almaty-8876" })).toBeVisible();
  await expect(page.locator(".lede")).toHaveText(
    "U.S. Department of State, synthetic test data. Provider not yet verified. Source ID 8876 in openaq-archive. Times in Almaty time, UTC+5.",
  );
});

test("the lead tabs switch the chart; the chosen model keeps its mark and rule", async ({ page, isMobile }) => {
  await page.goto("/forecast?lead=2");
  const tabs = page.getByTestId("lead-tabs");
  await expect(tabs.locator('[aria-current="page"]')).toHaveText("48 h");
  await expect(page.getByRole("img", { name: /the forecast 2 days ahead \(48 h\)/ })).toBeVisible();
  await tabs.getByRole("link", { name: "All three" }).click();
  await expect(page).toHaveURL(/\/forecast$/);
  await expect(page.getByRole("img", { name: /the forecast All three/ })).toBeVisible();
  const chosen = page.locator('[data-testid=evaluation] tr.is-chosen[data-lead="2"]');
  await expect(chosen).toHaveCount(1);
  await expect(chosen.locator(".chosen")).toHaveText("chosen on validation");
  // Stacked rows on a phone carry the rule on the row; wide tables on the first cell.
  const ruled = isMobile ? chosen : chosen.locator("td").first();
  const rule = await ruled.evaluate((el) => getComputedStyle(el).boxShadow);
  expect(rule).toBe("rgb(30, 77, 59) 2px 0px 0px 0px inset");
});

test("unknown station and unknown page give the 404 page", async ({ page }) => {
  for (const path of ["/stations/99999999", "/no-such-page", "/ru/no-such-page", "/dashboard/no-such-section"]) {
    const r = await page.goto(path);
    expect(r?.status(), path).toBe(404);
    await expect(page.locator("h1")).toHaveCount(1);
  }
});

test("chart tooltip gives value, unit, day and source on hover (desktop)", async ({ page, isMobile }) => {
  test.skip(isMobile, "hover only");
  await page.goto("/forecast");
  const plot = page.getByRole("img", { name: /the forecast All three/ });
  await expect(plot).toHaveAttribute("data-ready", "true");
  await plot.scrollIntoViewIfNeeded();
  const box = (await plot.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 5 });
  const tip = page.locator(".tip__title").locator("..");
  await expect(tip.first()).toContainText("Observed daily mean");
  await expect(tip.first()).toContainText("µg/m³");
  await expect(tip.first()).toContainText(/\d{1,2} [A-Z][a-z]{2} 2025/);
  await expect(tip.first().locator(".tip__source")).toContainText("OpenAQ archive, AirNow station 8876");
});

test("the About page shows the author's text unchanged", async ({ page }) => {
  for (const path of ["/method/about", "/kk/method/about"]) {
    await page.goto(path);
    const paragraphs = await page.locator("article.about p").allTextContents();
    expect(paragraphs.join("\n\n"), path).toBe(ABOUT);
    await expect(page.locator("article.about")).toHaveAttribute("lang", "en");
  }
  await page.goto("/method/about");
  await expect(page.locator("h1")).toHaveText("About QalaAir");
});

test("the headline is the exact opening line in each language", async ({ page }) => {
  const lines = {
    "/": "Understand the air. See the patterns. Prepare for what's ahead.",
    "/ru": "Понимайте воздух. Замечайте закономерности. Готовьтесь к тому, что впереди.",
    "/kk": "Ауаны түсініңіз. Заңдылықтарды көріңіз. Алдағыға дайын болыңыз.",
  };
  for (const [path, line] of Object.entries(lines)) {
    await page.goto(path);
    await expect(page.locator("h1#headline"), path).toHaveText(line);
  }
});

test("the footer carries the photo credit, licences, source, security.txt, privacy and copyright", async ({ page }) => {
  await page.goto("/");
  const foot = page.locator("footer.site-footer");
  await expect(foot).toContainText("Smog over Almaty, 12 January 2014. Photo: Igors Jefimovs, CC BY 3.0, via Wikimedia Commons");
  await expect(foot.getByRole("link", { name: "Smog over Almaty" })).toHaveAttribute("href", "https://commons.wikimedia.org/wiki/File:Smog_over_Almaty.jpg");
  await expect(foot.getByRole("link", { name: "security.txt" })).toHaveAttribute("href", "/.well-known/security.txt");
  await expect(foot.getByRole("link", { name: "Source code" })).toHaveAttribute("href", "https://github.com/Realavdulmouhd/QalaAir");
  await expect(foot).toContainText("Privacy: no cookies, no analytics, no third-party scripts.");
  await expect(foot).toContainText("Copyright 2026 Abdulrahman Suleiman");
});
