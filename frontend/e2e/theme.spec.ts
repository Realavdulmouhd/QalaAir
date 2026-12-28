import { expect, test } from "@playwright/test";

test("light by default; the switch sets dark, which is stored and applied before first paint", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(247, 246, 242)");
  const toggle = page.getByRole("button", { name: "Dark theme" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(14, 20, 18)");
  expect(await page.evaluate(() => localStorage.getItem("qalaair-theme"))).toBe("dark");

  // On the next load, record the theme the moment <body> exists, before any app script runs.
  await page.addInitScript(() => {
    new MutationObserver((_, mo) => {
      if (document.body) {
        (window as unknown as { __firstTheme: string }).__firstTheme = document.documentElement.dataset.theme ?? "light";
        mo.disconnect();
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/forecast");
  expect(await page.evaluate(() => (window as unknown as { __firstTheme: string }).__firstTheme)).toBe("dark");
  await page.getByRole("button", { name: "Dark theme" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => localStorage.getItem("qalaair-theme"))).toBe("light");
});

test("charts and the map follow the theme", async ({ page }) => {
  await page.goto("/dashboard/historical");
  const plot = page.locator(".chart__plot").first();
  await expect(plot).toHaveAttribute("data-ready", "true");
  const fillOf = () => plot.locator("svg text").first().getAttribute("fill");
  const light = await fillOf();
  await page.getByRole("button", { name: "Dark theme" }).click();
  await expect.poll(fillOf).not.toBe(light);
  await page.goto("/map");
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  const surface = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--surface").trim());
  expect(surface.toLowerCase()).toBe("#151d1a");
});

test("reduced motion: nothing animates, and Play steps one hour per press", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto("/map");
  await expect(page.locator(".btn").first()).toHaveCSS("transition-duration", "0s");
  const range = page.getByRole("slider", { name: /hour/i });
  const before = await range.inputValue();
  await page.locator(".timeline").getByRole("button", { name: "Play" }).click();
  await page.waitForTimeout(1200);
  const after = await range.inputValue();
  // At the newest hour one press wraps to the first; it never runs on by itself.
  expect(after).not.toBe(before);
  await page.waitForTimeout(1200);
  expect(await range.inputValue()).toBe(after);
  await ctx.close();
});

test("motion, where allowed, lasts between 150 and 250 ms", async ({ page }) => {
  await page.goto("/");
  const d = await page.locator(".btn").first().evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration) * 1000);
  expect(d).toBeGreaterThanOrEqual(150);
  expect(d).toBeLessThanOrEqual(250);
});
