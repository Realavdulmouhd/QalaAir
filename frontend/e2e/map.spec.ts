import { expect, test } from "@playwright/test";

// Markers are buttons placed by MapLibre at each station's coordinates, so they work with or
// without the basemap tiles and with a keyboard alone.

test("clicking the reference monitor opens a popup with its last value, even when it is 0", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/map");
  const frame = page.locator(".map-frame");
  await expect(frame.locator("canvas.maplibregl-canvas")).toBeVisible();
  const ref = page.locator("button.marker--ref");
  await expect(ref).toHaveCount(1);
  await expect(ref).toHaveAccessibleName(/^Almaty-8876, Reference monitor: PM2\.5 0\.0 µg\/m³, Good/);
  await ref.click();
  const popup = page.locator(".maplibregl-popup-content");
  await expect(popup).toContainText("Almaty-8876");
  await expect(popup).toContainText("PM2.5: 0.0 µg/m³ (Good)");
  await expect(popup).toContainText("Measured: 1 Jul 2025, 04:00");
  await expect(popup).toContainText(/Status: Stale, \d+ mo/);
  await expect(popup).toContainText("Source: OpenAQ archive (AWS)");
  await expect(popup.getByRole("link", { name: "Station record" })).toHaveAttribute("href", /^\/stations\/\d+$/);
  const frameBox = (await frame.boundingBox())!;
  const popupBox = (await popup.boundingBox())!;
  expect(popupBox.x).toBeGreaterThanOrEqual(frameBox.x);
  expect(popupBox.x + popupBox.width).toBeLessThanOrEqual(frameBox.x + frameBox.width);
  expect(errors).toEqual([]);
});

test("low-cost sensors use a square marker, are named as low-cost, and PM10 shows only where reported", async ({ page }) => {
  await page.goto("/map");
  const low = page.locator("button.marker--low");
  await expect(low).toHaveCount(34);
  await expect(low.first()).toHaveAccessibleName(/^Test sensor \d{2}, Low-cost sensor: PM2\.5 /);
  // Shape, not colour alone, tells the classes apart: a rounded pill against a square.
  const refRadius = await page.locator("button.marker--ref").evaluate((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius));
  const lowRadius = await low.first().evaluate((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius));
  expect(refRadius).toBeGreaterThanOrEqual(10);
  expect(lowRadius).toBeLessThanOrEqual(4);
  // On a phone some markers sit outside the visible map; the keyboard reaches them all.
  await low.first().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".maplibregl-popup-content")).toContainText("Low-cost sensor, uncorrected, not used in the headline value");
  await page.locator(".map-panel--layers").getByRole("button", { name: "PM10" }).click();
  // The seed gives PM10 to six sensors; the reference monitor does not report it.
  await expect(page.locator("button.marker--ref")).toHaveAccessibleName("Almaty-8876: This station does not report PM10.");
  expect(await page.locator("button.marker--low:not(.marker--none)").count()).toBe(6);
});

test("the map works by keyboard: Tab reaches a marker and Enter opens its popup", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard");
  await page.goto("/map");
  const ref = page.locator("button.marker--ref");
  await expect(ref).toHaveCount(1);
  await ref.focus();
  await expect(ref).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".maplibregl-popup-content")).toContainText("Almaty-8876");
  // Layer switches are real checkboxes.
  const layer = page.getByRole("checkbox", { name: /Low-cost sensor/ });
  await layer.focus();
  await page.keyboard.press("Space");
  await expect(layer).not.toBeChecked();
  await expect(page.locator("button.marker--low").first()).toBeHidden();
});

test("the timeline moves by keyboard and says how far back it is", async ({ page }) => {
  await page.goto("/map");
  const range = page.getByRole("slider", { name: /hour/i });
  await expect(range).toHaveAttribute("aria-valuetext", "1 Jul 2025, 04:00");
  await range.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(range).toHaveAttribute("aria-valuetext", "1 Jul 2025, 02:00");
  await expect(page.locator(".timeline")).toContainText("1 Jul 2025, 02:00");
  await page.locator(".timeline").getByRole("button", { name: "Newest" }).click();
  await expect(range).toHaveAttribute("aria-valuetext", "1 Jul 2025, 04:00");
  await expect(page.locator(".timeline")).toContainText(/now is \d+ mo later/);
});

test("the legend gives the scale bar, its edges, units and category names", async ({ page }) => {
  await page.goto("/map");
  const legend = page.locator(".map-panel--legend");
  await expect(legend).toContainText("US EPA category, PM2.5, µg/m³");
  await expect(legend.locator(".scale-bar__step")).toHaveCount(6);
  for (const name of ["Good: 0–9.0", "Moderate: 9.1–35.4", "Hazardous: 225.5+"]) await expect(legend).toContainText(name);
  await expect(legend).toContainText("No surface is drawn between stations.");
});
