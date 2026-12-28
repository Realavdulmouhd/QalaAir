// axe at three widths in both themes. pages.spec.ts scans the light theme at the project widths;
// this file adds the dark theme everywhere and the 768 px tablet width in light.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PAGES = [
  "/", "/history", "/map", "/forecast", "/method", "/method/quality", "/method/anomalies", "/method/weather", "/method/status", "/method/about",
  "/stations/1", "/dashboard/overview", "/dashboard/live", "/dashboard/map", "/dashboard/forecasting", "/dashboard/historical",
  "/dashboard/pollution", "/dashboard/weather", "/dashboard/anomalies", "/dashboard/quality", "/dashboard/methodology", "/ru/dashboard/live", "/kk",
];
const RUNS: { theme: "light" | "dark"; width: number }[] = [
  { theme: "dark", width: 390 }, { theme: "dark", width: 768 }, { theme: "dark", width: 1440 }, { theme: "light", width: 768 },
];

for (const path of PAGES) {
  test(`${path} passes axe in dark at 390, 768 and 1440 px and in light at 768 px`, async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "one run covers every width");
    test.setTimeout(90_000);
    for (const run of RUNS) {
      const ctx = await browser.newContext({ viewport: { width: run.width, height: 900 } });
      await ctx.addInitScript((theme) => { try { localStorage.setItem("qalaair-theme", theme); } catch { /* none */ } }, run.theme);
      const page = await ctx.newPage();
      await page.goto(path, { waitUntil: "load" });
      if (run.theme === "dark") await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      else await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");
      const scan = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .exclude(".maplibregl-canvas")
        .analyze();
      expect(scan.violations.map((v) => `${v.id}: ${v.nodes.length}`), `${run.theme} ${run.width}`).toEqual([]);
      await ctx.close();
    }
  });
}

test("a skip link leads past the header to the content", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard");
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#content$/);
});
