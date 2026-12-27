import { expect, test } from "@playwright/test";

function directives(csp: string) {
  return Object.fromEntries(csp.split(";").map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
}

test("pages carry a per-request nonce CSP with no inline script allowance", async ({ request }) => {
  const a = await request.get("/");
  const b = await request.get("/");
  const csp = a.headers()["content-security-policy"];
  expect(csp).toBeTruthy();
  const d = directives(csp);
  const nonce = d["script-src"].find((s: string) => s.startsWith("'nonce-"));
  expect(nonce).toMatch(/^'nonce-[A-Za-z0-9+/=]{16,}'$/);
  expect(d["script-src"]).not.toContain("'unsafe-inline'");
  expect(d["script-src"]).not.toContain("'unsafe-eval'");
  // Styles: only this site's sheets and nonce-carrying style elements; no inline style attributes.
  expect(d["style-src"]).toEqual(["'self'", nonce]);
  expect(csp).not.toContain("unsafe-inline");
  // The one outside host is the OpenFreeMap tile server; MapLibre's worker is served from this site.
  const hosts = csp.match(/https:\/\/[^\s;]+/g) ?? [];
  expect([...new Set(hosts)]).toEqual(["https://tiles.openfreemap.org"]);
  expect(d["object-src"]).toEqual(["'none'"]);
  expect(d["frame-ancestors"]).toEqual(["'none'"]);
  expect(directives(b.headers()["content-security-policy"])["script-src"]).not.toContain(nonce);
  // Every script tag in the page carries that nonce.
  const html = await a.text();
  const scripts = html.match(/<script\b[^>]*>/gi) ?? [];
  expect(scripts.length).toBeGreaterThan(0);
  for (const tag of scripts) expect(tag).toContain(`nonce="${nonce!.slice(7, -1)}"`);
  expect(a.headers()["x-content-type-options"]).toBe("nosniff");
  expect(a.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
});

test("the health endpoint through the web app has locked-down headers", async ({ request }) => {
  const r = await request.get("/api/v1/health");
  expect(r.status()).toBe(200);
  expect(r.headers()["content-security-policy"]).toBe("default-src 'none'; frame-ancestors 'none'");
  expect(r.headers()["x-content-type-options"]).toBe("nosniff");
  expect((await r.json()).database).toBe("ok");
});

test("HSTS is sent by the production server only", async ({ request }) => {
  const hsts = (await request.get("/")).headers()["strict-transport-security"];
  if (process.env.E2E_EXPECT_DEV === "1") expect(hsts).toBeUndefined();
  else expect(hsts).toBe("max-age=31536000; includeSubDomains");
});

test("security.txt follows RFC 9116", async ({ request }) => {
  const r = await request.get("/.well-known/security.txt");
  expect(r.status()).toBe(200);
  expect(r.headers()["content-type"]).toMatch(/^text\/plain/);
  const body = await r.text();
  expect(body).toContain("Contact: https://github.com/Realavdulmouhd/QalaAir/security/advisories/new");
  const expires = Date.parse(body.match(/^Expires: (.+)$/m)![1]);
  expect(expires).toBeGreaterThan(Date.now());
  expect(expires - Date.now()).toBeLessThanOrEqual(366 * 86400000);
});

test("the relay forwards only what the browser needs", async ({ request }) => {
  for (const path of ["/api/v1/stations", "/api/v1/overview", "/api/v1/stations/1/series", "/api/v1/stations/x/readings.csv"]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});

test("no page loads a script or style from another site, and no element carries an inline style", async ({ page }) => {
  const outside: string[] = [];
  const violations: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (["script", "stylesheet"].includes(r.resourceType()) && u.origin !== new URL(page.url() || "http://127.0.0.1").origin) outside.push(r.url());
  });
  page.on("console", (m) => { if (/Content Security Policy/.test(m.text())) violations.push(m.text().slice(0, 120)); });
  for (const path of ["/", "/forecast", "/dashboard/weather", "/map"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    const styled = await page.evaluate(() => [...document.querySelectorAll("body [style]")]
      .filter((e) => !e.closest(".maplibregl-map, .chart__plot, next-route-announcer"))
      .map((e) => `${e.tagName}.${e.className}`).slice(0, 5));
    // MapLibre and ECharts set positions through the style object at run time, which the CSP allows.
    expect(styled, path).toEqual([]);
  }
  expect(outside).toEqual([]);
  expect(violations).toEqual([]);
});
