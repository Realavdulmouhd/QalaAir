import { expect, test } from "@playwright/test";

test("English stays at the root; Russian and Kazakh live under their prefixes", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("nav.nav a")).toHaveText(["Overview", "Map", "Forecast", "History", "Methodology", "About"]);
  await expect(page.locator(".langs a")).toHaveText(["ENEnglish", "RUРусский", "KZҚазақша"]);
  await page.getByRole("link", { name: "Русский" }).click();
  await expect(page).toHaveURL(/\/ru$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await page.goto("/kk/forecast");
  await expect(page.locator("html")).toHaveAttribute("lang", "kk");
  await expect(page.locator('nav.nav a[aria-current="page"]')).toHaveAttribute("href", "/kk/forecast");
});

test("/en paths redirect to the root form", async ({ request }) => {
  const r = await request.get("/en/history", { maxRedirects: 0 });
  expect(r.status()).toBe(308);
  expect(r.headers()["location"]).toMatch(/\/history$/);
});

test("data values and units are the same in every language; dates follow each locale", async ({ page }) => {
  const grab = async (path: string) => {
    await page.goto(path);
    const snap = page.getByTestId("snapshot");
    return [await snap.getByTestId("snapshot-value").innerText(), await snap.locator("dd .mono").first().innerText(), await snap.innerText()];
  };
  const [enValue, enDate, enText] = await grab("/");
  const [ruValue, ruDate, ruText] = await grab("/ru");
  const [kkValue, kkDate, kkText] = await grab("/kk");
  // Same number; Russian and Kazakh write the decimal with a comma.
  expect(ruValue).toBe(enValue.replace(".", ","));
  expect(kkValue).toBe(enValue.replace(".", ","));
  for (const text of [enText, ruText, kkText]) expect(text).toContain("µg/m³");
  expect(enDate).toBe("1 Jul 2025, 04:00");
  expect(ruDate).toBe("1 июл. 2025 г., 04:00");
  expect(kkDate).toBe("2025 ж. 1 шіл., 04:00");
});

test("numbers use the locale's separators", async ({ page }) => {
  await page.goto("/ru/dashboard/anomalies");
  const ru = await page.getByTestId("flag-summary").locator("td.num").first().innerText();
  await page.goto("/dashboard/anomalies");
  const en = await page.getByTestId("flag-summary").locator("td.num").first().innerText();
  expect(Number(en.replace(/,/g, ""))).toBe(Number(ru.replace(/\s/g, "")));
  if (Number(en.replace(/,/g, "")) >= 1000) {
    expect(en).toContain(",");
    expect(ru).toMatch(/\d\s\d{3}/);
  }
});

test("the page lede states the time zone, UTC+5", async ({ page }) => {
  await page.goto("/dashboard/historical");
  const lede = page.locator(".page-head .lede, .dash__content .lede").first();
  await expect(lede).toContainText("UTC+5");
});

test("each page names the time zone once, not on every time", async ({ page }) => {
  for (const path of ["/", "/map", "/forecast", "/history", "/stations/1", "/dashboard/live", "/dashboard/anomalies", "/ru/dashboard/quality", "/kk/method"]) {
    await page.goto(path);
    await expect(page.locator('[data-state="loading"]')).toHaveCount(0);
    // The methodology text explains the 2024 move from UTC+6; that sentence is about the zone, not a label.
    const n = await page.evaluate(() =>
      (document.body.innerText.split(/(?<=[.!?])\s+/).filter((x) => !x.includes("UTC+6")).join(" ").match(/UTC\+5/g) ?? []).length);
    expect(n, path).toBe(1);
  }
});
