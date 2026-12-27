import { expect, test } from "@playwright/test";

const SECTIONS: [string, string][] = [
  ["overview", "Overview"], ["live", "Live monitoring"], ["map", "Interactive map"], ["forecasting", "Forecasting"],
  ["historical", "Historical analysis"], ["pollution", "Pollution analysis"], ["weather", "Weather relationships"],
  ["anomalies", "Anomaly detection"], ["quality", "Data quality"], ["methodology", "Methodology"],
];

test("the dashboard opens on the overview, and each of the ten sections has its own address", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard\/overview$/);
  for (const [slug, name] of SECTIONS) {
    await page.goto(`/dashboard/${slug}`);
    await expect(page.locator("h1"), slug).toHaveText(name);
    await expect(page.locator('nav.dash__side a[aria-current="page"]'), slug).toHaveText(name);
    await expect(page.locator("[data-state]").first(), slug).toBeAttached();
  }
});

test("the header shows the full logo on the homepage and the mark alone in the dashboard", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".site-header .brand svg")).toHaveAttribute("data-logo", "full");
  await page.goto("/dashboard/overview");
  await expect(page.locator(".site-header .brand svg")).toHaveAttribute("data-logo", "mark");
  await expect(page.locator(".site-header .brand")).toHaveAccessibleName(/QalaAir/);
});

test("the sidebar folds to icons, keeps names for screen readers, and stays folded across sections", async ({ page, isMobile }) => {
  test.skip(isMobile, "the sidebar is a row on a phone");
  await page.goto("/dashboard/overview");
  const dash = page.locator(".dash");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(dash).toHaveAttribute("data-collapsed", "true");
  await expect(page.locator(".dash__label").first()).toHaveCSS("position", "absolute");
  await expect(page.getByRole("link", { name: "Data quality" })).toBeVisible();
  await page.getByRole("link", { name: "Data quality" }).click();
  await expect(page).toHaveURL(/\/dashboard\/quality/);
  await expect(page.locator(".dash")).toHaveAttribute("data-collapsed", "true");
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(page.locator(".dash")).toHaveAttribute("data-collapsed", "false");
});

test("top bar: pollutant, period and standard are links that keep the rest of the view", async ({ page }) => {
  await page.goto("/dashboard/live");
  const bar = page.locator(".dash__bar");
  await expect(bar.getByRole("group", { name: "Pollutant" }).locator('[aria-current="true"]')).toHaveText("PM2.5");
  await expect(bar.getByRole("group", { name: "Period" }).locator('[aria-current="true"]')).toHaveText("72 h");
  await expect(bar.getByRole("group", { name: "Standard" }).locator('[aria-current="true"]')).toHaveText("WHO 2021");
  await bar.getByRole("link", { name: "7 d" }).click();
  await expect(page).toHaveURL(/period=7d/);
  await bar.getByRole("link", { name: "PM10" }).click();
  await expect(page).toHaveURL(/p=pm10/);
  await expect(page).toHaveURL(/period=7d/);
  for (const name of ["24 h", "72 h", "7 d", "30 d", "1 y"]) await expect(bar.getByRole("link", { name, exact: true })).toBeVisible();
  // Moving to another section keeps the view.
  await page.locator("nav.dash__side").getByRole("link", { name: "Historical analysis" }).click();
  await expect(page).toHaveURL(/\/dashboard\/historical\?.*p=pm10/);
});

test("the WHO 2021 and US EPA switch changes the reference lines", async ({ page }) => {
  // Charts draw as they come near the screen, so pass over the page before reading their text.
  const drawAll = () => page.evaluate(async () => {
    for (let y = 0; y <= document.body.scrollHeight; y += 500) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
  });
  await page.goto("/dashboard/live?period=7d");
  await drawAll();
  await expect(page.locator(".chart__plot svg text").filter({ hasText: "WHO 24-h guideline 15" }).first()).toBeAttached();
  await page.locator(".dash__bar").getByRole("link", { name: "US EPA AQI" }).click();
  await expect(page).toHaveURL(/std=epa/);
  await drawAll();
  await expect(page.locator(".chart__plot svg text").filter({ hasText: /Moderate|Unhealthy/ }).first()).toBeAttached();
  const labels = await page.locator(".chart__plot svg text").allTextContents();
  expect(labels.some((l) => l.includes("WHO"))).toBe(false);
  expect(labels.some((l) => /Moderate|Unhealthy/.test(l))).toBe(true);
});

test("a custom period is a plain form with two dates", async ({ page }) => {
  await page.goto("/dashboard/live");
  await page.locator(".custom-period summary").click();
  const form = page.locator(".custom-period form");
  await form.getByLabel("From", { exact: true }).fill("2025-06-20");
  await form.getByLabel("To", { exact: true }).fill("2025-06-25");
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/period=custom&from=2025-06-20&to=2025-06-25/);
  await expect(page.locator(".custom-period summary")).toHaveClass(/is-on/);
  await expect(page.locator(".dash__content")).toContainText("20 Jun 2025");
});

test("the weather section says there is no upper-air data and claims nothing about inversions", async ({ page }) => {
  await page.goto("/dashboard/weather");
  await expect(page.getByText("No upper-air data")).toBeVisible();
  await expect(page.locator(".dash__content")).toContainText("GHCNh");
  const text = (await page.locator(".dash__content").innerText()).toLowerCase();
  expect(text.match(/inversion/g)?.length ?? 0).toBe(1);
  expect(text).toContain("makes no claim about them");
});

test("anomaly rules come from the backend and the newest flags name station, rule, value and hour", async ({ page }) => {
  await page.goto("/dashboard/anomalies");
  const summary = page.getByTestId("flag-summary");
  await expect(summary.locator("tbody tr").first()).toBeVisible();
  const rules = await summary.locator("tbody tr td:first-child").allTextContents();
  expect(rules).toContain("Spike");
  const items = page.getByTestId("flag-items");
  await expect(items.locator("tbody tr").first()).toContainText(/\d{1,2} [A-Z][a-z]{2} 2025, \d{2}:\d{2}/);
  await expect(items.locator("tbody tr").first()).toContainText("µg/m³");
  await page.goto("/dashboard/methodology");
  await expect(page.getByTestId("flag-rules")).toContainText("MAD z score above 5");
  await expect(page.getByTestId("freshness-rules")).toContainText("newest reading less than 2 hours old");
  await expect(page.getByTestId("freshness-rules")).toContainText("more than 6 hours old");
});
