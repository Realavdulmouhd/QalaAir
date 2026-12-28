import { expect, test } from "@playwright/test";

const PHONE_PAGES = [
  "/", "/history", "/map", "/forecast", "/method", "/method/quality", "/method/anomalies", "/method/weather", "/method/status", "/method/about",
  "/dashboard/overview", "/dashboard/live", "/dashboard/forecasting", "/dashboard/historical", "/dashboard/pollution",
  "/dashboard/weather", "/dashboard/anomalies", "/dashboard/quality", "/dashboard/methodology",
];

test("every menu item is on screen at 390 px in every language, none hidden", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone width");
  for (const path of ["/", "/ru", "/kk"]) {
    await page.goto(path);
    const links = page.locator("nav.nav a");
    await expect(links).toHaveCount(6);
    for (const link of await links.all()) await expect(link, path).toBeVisible();
    const boxes = await links.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right, h: r.height })));
    expect(Math.min(...boxes.map((b) => b.left)), path).toBeGreaterThanOrEqual(0);
    expect(Math.max(...boxes.map((b) => b.right)), path).toBeLessThanOrEqual(390);
    // Each item keeps a 24 px tap target.
    expect(Math.min(...boxes.map((b) => b.h)), path).toBeGreaterThanOrEqual(24);
    const nav = page.locator("nav.nav");
    expect(await nav.evaluate((n) => n.scrollWidth - n.clientWidth), path).toBeLessThanOrEqual(0);
  }
});

test("the active section is bold with a 2 px primary underline", async ({ page }) => {
  await page.goto("/history");
  const active = page.locator('nav.nav a[aria-current="page"]');
  await expect(active).toHaveText("History");
  const style = await active.evaluate((a) => { const s = getComputedStyle(a); return [s.fontWeight, s.boxShadow]; });
  expect(style).toEqual(["600", "rgb(30, 77, 59) 0px -2px 0px 0px inset"]);
});

test("chart text keeps at least 12 px on a phone", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone width");
  for (const path of ["/", "/forecast", "/method/weather", "/dashboard/historical"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(page.locator('[data-state="loading"]')).toHaveCount(0);
    // Charts draw when they come near the screen, so pass over the whole page first.
    await page.evaluate(async () => {
      for (let y = 0; y <= document.body.scrollHeight; y += 500) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
    });
    await page.waitForFunction(() => {
      const plots = document.querySelectorAll(".chart__plot");
      return plots.length > 0 && Array.from(plots).every((p) => p.getAttribute("data-ready") === "true");
    });
    const sizes = await page.locator(".chart__plot svg text").evaluateAll((els) =>
      // Only text that is drawn on screen; ECharts keeps some empty or detached nodes while it lays out.
      els.filter((t) => (t.textContent ?? "").trim() !== "" && t.isConnected && (t as SVGGraphicsElement).getBBox().width > 0)
        .map((t) => {
          // Scale from the transform, so rotated labels (a = 0) count at their real size.
          const m = (t as SVGGraphicsElement).getScreenCTM();
          return parseFloat(getComputedStyle(t).fontSize) * (m ? Math.hypot(m.a, m.b) : 1);
        }));
    expect(sizes.length, path).toBeGreaterThan(5);
    expect(sizes.every(Number.isFinite), path).toBe(true);
    expect(Math.min(...sizes), path).toBeGreaterThanOrEqual(12);
  }
});

test("no table cell is clipped or outside the screen on a phone", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone width");
  await page.goto("/map");
  const station = await page.getByRole("link", { name: "Almaty-8876" }).first().getAttribute("href");
  for (const path of [...PHONE_PAGES, station!]) {
    await page.goto(path);
    const bad = await page.locator("table td").evaluateAll((cells) => cells.flatMap((td) => {
      const r = td.getBoundingClientRect();
      if (r.width === 0) return [];
      const clipped = td.scrollWidth > td.clientWidth + 1;
      const outside = r.left < -0.5 || r.right > window.innerWidth + 0.5;
      // A cell inside a scroll box may sit past the screen edge on purpose; the box itself must not.
      const scroller = td.closest(".table-wrap");
      const sr = scroller?.getBoundingClientRect();
      const boxOutside = sr ? sr.left < -0.5 || sr.right > window.innerWidth + 0.5 : outside;
      return clipped || boxOutside ? [`${td.getAttribute("data-label")}: ${td.textContent?.slice(0, 40)}`] : [];
    }));
    expect(bad, path).toEqual([]);
  }
});

test("no page scrolls sideways on a phone", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phone width");
  for (const path of [...PHONE_PAGES, "/ru/forecast", "/kk/method", "/kk/dashboard/weather"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test("on a phone the dashboard sections are one scrolling row with every label", async ({ page, isMobile }) => {
  await page.goto("/dashboard/weather");
  const links = page.locator("nav.dash__side a");
  await expect(links).toHaveCount(10);
  await expect(page.locator('nav.dash__side a[aria-current="page"]')).toHaveText("Weather relationships");
  if (isMobile) {
    const tops = await links.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    await page.locator("nav.dash__side a").last().scrollIntoViewIfNeeded();
    await expect(links.last()).toBeInViewport();
    await expect(links.last()).toHaveText("Methodology");
  } else {
    const lefts = await links.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
  }
});

test("a notice is a 4 px rule with no tinted box wider than its text", async ({ page, isMobile }) => {
  await page.goto("/forecast");
  const notice = page.locator(".notice").first();
  const style = await notice.evaluate((n) => { const s = getComputedStyle(n); return [s.borderLeftWidth, s.backgroundColor]; });
  expect(style).toEqual(["4px", "rgba(0, 0, 0, 0)"]);
  await expect(notice.locator(".notice__title")).toHaveCSS("font-weight", "600");
  test.skip(isMobile, "on a phone the text fills the width");
  const gap = await notice.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return el.getBoundingClientRect().right - Math.max(...Array.from(range.getClientRects()).map((r) => r.right));
  });
  expect(gap).toBeLessThanOrEqual(40);
});

test("fonts come from this site only, and Kazakh and Russian letters render in IBM Plex Sans", async ({ page }) => {
  const fontRequests: string[] = [];
  page.on("request", (r) => { if (r.resourceType() === "font" || /\.(woff2?|ttf|otf)$/.test(r.url())) fontRequests.push(new URL(r.url()).pathname); });
  await page.goto("/kk");
  await page.evaluate(() => document.fonts.ready);
  expect(fontRequests.length).toBeGreaterThan(0);
  for (const f of fontRequests) expect(f).toMatch(/^\/fonts\/ibm-plex-[a-z0-9-]+\.woff2$/);
  const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(family.split(",")[0].replace(/"/g, "")).toBe("IBM Plex Sans");
  const check = await page.evaluate(async () => {
    await document.fonts.load('16px "IBM Plex Sans"', "әғқңөұүһі");
    const draw = (ch: string, font: string) => {
      const c = document.createElement("canvas");
      c.width = 40; c.height = 40;
      const ctx = c.getContext("2d")!;
      ctx.font = font;
      ctx.fillText(ch, 4, 30);
      return Array.from(ctx.getImageData(0, 0, 40, 40).data).join(",");
    };
    // A letter drawn by Plex differs from the same letter in a fallback face, and is not blank.
    const blank = Array(40 * 40 * 4).fill(0).join(",");
    return Array.from("әғқңөұүһіжщэ").filter((ch) => {
      const plex = draw(ch, '28px "IBM Plex Sans"');
      return plex === blank || plex === draw(ch, "28px monospace") || !document.fonts.check('16px "IBM Plex Sans"', ch);
    });
  });
  expect(check).toEqual([]);
});

test("figures use Plex Mono with tabular digits", async ({ page }) => {
  await page.goto("/");
  const v = page.getByTestId("snapshot-value");
  await expect(v).toHaveCSS("font-variant-numeric", /tabular-nums/);
  const family = await v.evaluate((el) => getComputedStyle(el).fontFamily);
  expect(family.split(",")[0].replace(/"/g, "")).toBe("IBM Plex Mono");
});

test("only floating map panels cast a shadow; cards use a 1 px hairline", async ({ page }) => {
  await page.goto("/");
  // Wait for streamed widgets, so the card read is not a loading box React is about to swap out.
  await expect(page.locator('[data-state="loading"]')).toHaveCount(0);
  const card = page.locator(".card").first();
  const snap = page.getByTestId("snapshot");
  for (const el of [card, snap]) {
    const s = await el.evaluate((n) => { const c = getComputedStyle(n); return [c.boxShadow, c.borderTopWidth]; });
    expect(s).toEqual(["none", "1px"]);
  }
  await expect(page.locator(".card").first()).toHaveCSS("border-radius", "12px");
});

test("the AQI category and the text after it share one baseline", async ({ page }) => {
  await page.goto("/");
  const chip = page.getByTestId("snapshot").locator(".chip-aqi");
  await expect(chip).toBeVisible();
  const offset = await chip.evaluate((el) => {
    const label = Array.from(el.childNodes).find((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())!;
    const after = el.nextElementSibling!;
    const bottom = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getClientRects()[0].bottom;
    };
    return Math.abs(bottom(label) - bottom(after.firstChild!));
  });
  expect(offset).toBeLessThanOrEqual(0.5);
});

test("the methodology page's AQI section is labelled by its heading", async ({ page }) => {
  await page.goto("/method");
  await expect(page.getByRole("region", { name: "Air quality categories", exact: true })).toBeVisible();
});
