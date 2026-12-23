import { expect, test, type Locator, type Page } from "@playwright/test";

const REFERENCE_FILL = [0x24, 0x57, 0xa6];

/** Centre of the pixels in a screenshot of `area` that match `rgb`, in page coordinates. */
async function findColour(page: Page, area: Locator, rgb: number[], tolerance = 18) {
  await area.scrollIntoViewIfNeeded();
  const png = (await area.screenshot()).toString("base64");
  const box = (await area.boundingBox())!;
  const hit = await page.evaluate(async ({ png, rgb, tolerance }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, img.width, img.height).data;
    let sx = 0, sy = 0, n = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (Math.abs(px[i] - rgb[0]) <= tolerance && Math.abs(px[i + 1] - rgb[1]) <= tolerance && Math.abs(px[i + 2] - rgb[2]) <= tolerance) {
        sx += (i / 4) % img.width;
        sy += Math.floor(i / 4 / img.width);
        n++;
      }
    }
    return n ? { x: sx / n, y: sy / n, n, width: img.width } : null;
  }, { png, rgb, tolerance });
  if (!hit) return null;
  const scale = hit.width / box.width;
  return { x: box.x + hit.x / scale, y: box.y + hit.y / scale, pixels: hit.n };
}

test("clicking the reference monitor opens a popup with its last value, even when it is 0", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/map");
  const frame = page.locator(".map-frame");
  await expect(frame.locator("canvas.maplibregl-canvas")).toBeVisible();

  let marker: Awaited<ReturnType<typeof findColour>> = null;
  await expect.poll(async () => (marker = await findColour(page, frame, REFERENCE_FILL)) !== null, { timeout: 15_000 }).toBe(true);
  await page.mouse.click(marker!.x, marker!.y);

  const popup = page.locator(".maplibregl-popup-content");
  await expect(popup).toContainText("Almaty-8876");
  await expect(popup).toContainText("Last PM2.5: 0.0 µg/m³");
  await expect(popup).toContainText("Status: stale (historical)");
  await expect(popup.getByRole("link", { name: "Station record" })).toHaveAttribute("href", /^\/stations\/\d+$/);
  const frameBox = (await frame.boundingBox())!;
  const popupBox = (await popup.boundingBox())!;
  expect(popupBox.x).toBeGreaterThanOrEqual(frameBox.x);
  expect(popupBox.x + popupBox.width).toBeLessThanOrEqual(frameBox.x + frameBox.width);
  expect(errors).toEqual([]);
});
