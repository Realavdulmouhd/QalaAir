import { expect, test } from "@playwright/test";

test("smog stripes: one row per year, hatched gaps, a legend with values, and the credit line", async ({ page }) => {
  await page.goto("/history");
  const widget = page.locator(".widget").filter({ hasText: "Every day of the reference record" });
  const plot = widget.locator(".chart__plot");
  await plot.scrollIntoViewIfNeeded();
  await expect(plot).toHaveAttribute("data-ready", "true");
  const labels = await plot.locator("svg text").allTextContents();
  expect(labels.filter((l) => /^\d{4}$/.test(l))).toEqual(["2022", "2023", "2024", "2025"]);
  await expect(widget.locator(".chart__legend li")).toHaveText([
    "0–9.0", "9.1–35.4", "35.5–55.4", "55.5–125.4", "125.5–225.4", "225.5+", "Fewer valid hours than a mean needs",
  ]);
  await expect(widget.locator(".chart__legend li").last().locator(".chart__key")).toHaveClass(/chart__key--hatch/);
  await expect(widget).toContainText("After Ed Hawkins' warming stripes (showyourstripes.info).");
  // The seed drops data for part of February 2025, so some days have no mean, and say so in words.
  await widget.getByRole("button", { name: "Show as table" }).click();
  const gap = widget.locator("tbody tr").filter({ hasText: /^24 Feb 2025/ });
  await expect(gap).toHaveCount(1);
  await expect(gap).toContainText("no value");
});

test("hour-by-month grid: hover shows month, hour, median and count; the table gives every cell by keyboard", async ({ page, isMobile }) => {
  await page.goto("/history");
  const widget = page.locator(".widget").filter({ hasText: "Hour of day by month" });
  const plot = widget.locator(".chart__plot");
  await plot.scrollIntoViewIfNeeded();
  await expect(plot).toHaveAttribute("data-ready", "true");
  if (!isMobile) {
    const box = (await plot.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.2);
    await page.mouse.move(box.x + box.width * 0.52, box.y + box.height * 0.2, { steps: 3 });
    await expect(widget.locator(".tip__title").first()).toHaveText(/^[A-Z][a-z]+, \d{2}:00$/);
    const tip = widget.locator(".tip__title").first().locator("..");
    await expect(tip).toContainText(/[\d.]+ PM2\.5, µg\/m³|Fewer valid hours than a mean needs/);
    await expect(tip).toContainText(/median of [\d,]+ valid hours/);
  }
  const toggle = widget.getByRole("button", { name: "Show as table" });
  await toggle.scrollIntoViewIfNeeded();
  await toggle.focus();
  await page.keyboard.press("Enter");
  const rows = widget.locator("tbody tr");
  // One row per cell: 12 months by 24 local hours, each with its median and its count.
  await expect(rows).toHaveCount(288);
  await expect(widget.locator("thead th")).toHaveText(["Month", "Hour", "PM2.5, µg/m³", "Valid hours"]);
  await expect(rows.first().locator("td").first()).toHaveText("January");
});

test("the photo carries its credit, licence and links", async ({ page }) => {
  await page.goto("/history");
  const fig = page.locator("figure.photo");
  await expect(fig.locator("figcaption")).toHaveText(
    "Smog over Almaty, 12 January 2014. Photo: Igors Jefimovs, CC BY 3.0, via Wikimedia Commons",
  );
  await expect(fig.getByRole("link", { name: "Smog over Almaty" })).toHaveAttribute("href", "https://commons.wikimedia.org/wiki/File:Smog_over_Almaty.jpg");
  await expect(fig.getByRole("link", { name: "CC BY 3.0" })).toHaveAttribute("href", "https://creativecommons.org/licenses/by/3.0/");
  const img = fig.locator("img");
  await img.scrollIntoViewIfNeeded();
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
});
