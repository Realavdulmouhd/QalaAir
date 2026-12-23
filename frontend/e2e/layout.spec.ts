import { expect, test } from "@playwright/test";

test("overview heading and the notice date come from the data", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText("PM2.5 in Almaty");
  // The seed's last reading is 2025-06-30 23:00 UTC, which is 1 July 04:00 in Almaty.
  await expect(page.locator(".notice h2")).toHaveText("Last reading: 1 Jul 2025");
});

test("the notice box ends where its text ends", async ({ page, isMobile }) => {
  test.skip(isMobile, "on a phone the text fills the screen width, so box and text always match");
  await page.goto("/");
  const gap = await page.locator(".notice").first().evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const right = Math.max(...Array.from(range.getClientRects()).map((r) => r.right));
    return el.getBoundingClientRect().right - right;
  });
  expect(gap).toBeLessThanOrEqual(20);
});

test("the AQI category and the text after it share one baseline", async ({ page }) => {
  await page.goto("/");
  const meta = page.locator(".reading__meta");
  await expect(meta.locator(".aqi-chip")).toBeVisible();
  const offset = await meta.evaluate((el) => {
    const chip = el.querySelector(".aqi-chip")!;
    const label = Array.from(chip.childNodes).find((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())!;
    const after = chip.nextSibling!;
    const bottom = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().bottom;
    };
    return Math.abs(bottom(label) - bottom(after));
  });
  expect(offset).toBeLessThanOrEqual(0.5);
});

test("the header tagline fits on one line", async ({ page, isMobile }) => {
  test.skip(isMobile, "the tagline is hidden on narrow screens");
  await page.goto("/");
  const lines = await page.locator(".masthead__dek").evaluate((el) =>
    Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
  expect(lines).toBe(1);
});

test("IBM Plex Sans is served by the app, with no request to Google Fonts", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (r) => { if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) external.push(r.url()); });
  await page.goto("/");
  const font = await page.evaluate(async () => {
    await document.fonts.ready;
    return { family: getComputedStyle(document.querySelector("h1")!).fontFamily, loaded: document.fonts.check('600 16px "IBM Plex Sans"') };
  });
  expect(font.family).toContain("IBM Plex Sans");
  expect(font.loaded).toBe(true);
  expect(external).toEqual([]);
  const licence = await page.request.get("/fonts/OFL.txt");
  expect(licence.status()).toBe(200);
  expect(await licence.text()).toContain("SIL OPEN FONT LICENSE Version 1.1");
});

test("the sources page AQI section is labelled by its heading", async ({ page }) => {
  await page.goto("/sources");
  await expect(page.getByRole("region", { name: "Air quality categories", exact: true })).toBeVisible();
});

test("no page scrolls sideways on a phone", async ({ page, isMobile }) => {
  test.skip(!isMobile, "only a narrow screen can be overflowed by the month strip and tables");
  await page.goto("/stations");
  const station = await page.getByRole("link", { name: "Almaty-8876" }).first().getAttribute("href");
  for (const path of ["/", "/map", "/stations", station!, "/forecast", "/weather", "/anomalies", "/quality", "/status", "/sources"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
