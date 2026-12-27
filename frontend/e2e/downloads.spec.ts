import { expect, test } from "@playwright/test";

test("the station page downloads a CSV with its source lines first", async ({ page }) => {
  await page.goto("/map");
  await page.getByRole("link", { name: "Almaty-8876" }).first().click();
  await page.getByLabel("From (UTC)").fill("2025-06-29");
  await page.getByLabel("To (UTC)").fill("2025-07-01");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const text = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  const lines = text.split(/\r?\n/);
  expect(lines[0]).toMatch(/^# QalaAir readings: station Almaty-8876/);
  expect(lines.slice(0, 6).map((l) => l.split(":")[0])).toEqual(["# QalaAir readings", "# Source", "# Licence", "# Units", "# Times", "# Range"]);
  expect(lines[6]).toBe("measured_at_utc,parameter,value,unit,raw_value,raw_unit,raw_timestamp,quality_flag,quality_reasons,ingested_from");
  expect(lines.length).toBeGreaterThan(30);
});

test("a range over 400 days is refused", async ({ request }) => {
  const r = await request.get("/api/v1/stations/1/readings.csv?start=2023-01-01&end=2025-01-01");
  expect(r.status()).toBe(422);
});

test("Download data gives the current dashboard view as CSV, with its source and view first", async ({ page }) => {
  await page.goto("/dashboard/live?p=pm10&period=7d");
  const link = page.getByRole("link", { name: "Download data" });
  await expect(link).toHaveAttribute("href", /^\/api\/download\/live\?.*p=pm10/);
  await expect(link).toHaveAttribute("href", /period=7d/);
  const r = await page.request.get((await link.getAttribute("href"))!);
  expect(r.status()).toBe(200);
  expect(r.headers()["content-type"]).toMatch(/^text\/csv/);
  expect(r.headers()["content-disposition"]).toMatch(/^attachment; filename="qalaair-live[\w-]*\.csv"$/);
  const lines = (await r.text()).split(/\r?\n/);
  const head = lines.filter((l) => l.startsWith("# "));
  expect(head.join("\n")).toMatch(/Source/);
  expect(head.join("\n")).toMatch(/PM10/);
  expect(head.join("\n")).toMatch(/µg\/m³|ug\/m3/);
  expect(lines.length).toBeGreaterThan(head.length + 1);
});

test("every dashboard section downloads, and an unknown section is a 404", async ({ request }) => {
  for (const s of ["overview", "live", "map", "forecasting", "historical", "pollution", "weather", "anomalies", "quality", "methodology"]) {
    const r = await request.get(`/api/download/${s}`);
    expect(r.status(), s).toBe(200);
    expect(r.headers()["content-type"], s).toMatch(/^text\/csv/);
    expect((await r.text()).startsWith("# "), s).toBe(true);
  }
  expect((await request.get("/api/download/nothing")).status()).toBe(404);
});

test("no CSV cell starts with a formula character", async ({ request }) => {
  for (const s of ["live", "anomalies", "quality"]) {
    const body = await (await request.get(`/api/download/${s}`)).text();
    const cells = body.split(/\r?\n/).filter((l) => l && !l.startsWith("# ")).flatMap((l) => l.split(","));
    const bad = cells.map((c) => c.replace(/^"/, "")).filter((c) => /^[=+@\t\r]/.test(c) || /^-[^\d.]/.test(c));
    expect(bad, s).toEqual([]);
  }
});
