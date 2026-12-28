// Renders the raster brand files from the SVGs that make-brand.py writes:
//   public/brand/qalaair-mark-512.png, -1024.png, qalaair-logo-1200.png (transparent)
//   public/favicon.ico (16, 32, 48), apple-touch-icon.png, icon-192.png, icon-512.png,
//   icon-maskable-512.png, og.png, and docs/brand/sizes.png.
// Run after changing the mark: npm run brand
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const read = (p) => readFileSync(here(p), "utf8");
const mark = read("../public/brand/qalaair-mark.svg");
const small = read("../public/brand/qalaair-mark-small.svg");
const logo = read("../public/brand/qalaair-logo.svg");
const font = readFileSync(here("../public/fonts/ibm-plex-sans-var.woff2")).toString("base64");

// The palette from src/styles/tokens.css. Dark mode draws the mark in the dark-mode inks.
const LIGHT = { bg: "#F7F6F2", primary: "#1E4D3B", secondary: "#1C7470", text: "#17201C", muted: "#56625C" };
const DARK = { bg: "#0E1412", primary: "#5FA884", secondary: "#4FB3AC", text: "#E6EBE8", muted: "#9BA9A2" };
const inks = (svg, t) => svg.replaceAll(LIGHT.primary, t.primary).replaceAll(LIGHT.secondary, t.secondary);
const sized = (svg, w, h = w) => svg.replace(/ width="[\d.]+" height="[\d.]+"/, ` width="${w}" height="${h}"`);

const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
const page = await browser.newPage({ deviceScaleFactor: 1 });

async function render(html, width, height, transparent = false) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<!doctype html><html><head><style>
    @font-face { font-family: Plex; src: url(data:font/woff2;base64,${font}) format("woff2"); font-weight: 400 600; }
    html, body { margin: 0; background: transparent; } svg { display: block; }
  </style></head><body>${html}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({ clip: { x: 0, y: 0, width, height }, omitBackground: transparent });
}

const centred = (svg, size, box, bg) =>
  `<div style="width:${size}px;height:${size}px;display:grid;place-items:center;background:${bg ?? "transparent"}">${sized(svg, box)}</div>`;

const out = {};
out["public/brand/qalaair-mark-512.png"] = await render(sized(mark, 512), 512, 512, true);
out["public/brand/qalaair-mark-1024.png"] = await render(sized(mark, 1024), 1024, 1024, true);
const logoW = 1200;
const logoH = Math.round((logoW * 48) / Number(logo.match(/viewBox="0 0 ([\d.]+)/)[1]));
out["public/brand/qalaair-logo-1200.png"] = await render(sized(logo, logoW, logoH), logoW, logoH, true);

// Icons on the light page colour. The mark fills 70% of a plain icon; in the maskable icon it
// stays inside the central circle of 80% diameter that every launcher shape keeps.
out["public/apple-touch-icon.png"] = await render(centred(mark, 180, 126, LIGHT.bg), 180, 180);
out["public/icon-192.png"] = await render(centred(mark, 192, 134, LIGHT.bg), 192, 192);
out["public/icon-512.png"] = await render(centred(mark, 512, 358, LIGHT.bg), 512, 512);
out["public/icon-maskable-512.png"] = await render(centred(mark, 512, 290, LIGHT.bg), 512, 512);

const icoSizes = [16, 32, 48];
const icoPngs = [];
for (const s of icoSizes) icoPngs.push(await render(sized(s < 48 ? small : mark, s), s, s, true));
out["public/favicon.ico"] = ico(icoSizes, icoPngs);

out["public/og.png"] = await render(
  `<div style="width:1200px;height:630px;box-sizing:border-box;padding:96px;background:${LIGHT.bg};color:${LIGHT.text};
    font-family:Plex,sans-serif;display:flex;flex-direction:column;justify-content:space-between">
    ${sized(logo, 480, Math.round((480 * 48) / Number(logo.match(/viewBox="0 0 ([\d.]+)/)[1])))}
    <div style="font-size:40px;line-height:1.35;font-weight:500;max-width:960px">Understand the air. See the patterns. Prepare for what's ahead.</div>
    <div style="font-size:24px;color:${LIGHT.muted}">PM2.5 and PM10 in Almaty, with the age of every reading.</div>
  </div>`,
  1200,
  630,
);

// Size sheet: the small mark at 16, 24 and 32 px, the full mark from 64 px, on both page colours.
const SIZES = [16, 24, 32, 64, 128, 512];
const cell = (t, s) => `<div style="display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:12px">
  ${sized(inks(s <= 32 ? small : mark, t), s)}
  <div style="font:500 13px/1 Plex,sans-serif;letter-spacing:.06em;color:${t.muted}">${s} PX</div></div>`;
const row = (t, label) => `<div style="background:${t.bg};padding:40px 48px;display:flex;align-items:flex-end;gap:48px">
  <div style="font:600 13px/1 Plex,sans-serif;letter-spacing:.08em;color:${t.muted};width:64px;align-self:flex-start">${label}</div>
  ${SIZES.map((s) => cell(t, s)).join("")}</div>`;
out["../docs/brand/sizes.png"] = await render(`${row(LIGHT, "LIGHT")}${row(DARK, "DARK")}`, 1360, 1290);

for (const [path, data] of Object.entries(out)) writeFileSync(here(`../${path}`), data);
await browser.close();
console.log(`Wrote ${Object.keys(out).length} files`);

/** An ICO file that holds PNG images, which every current browser reads. */
function ico(sizes, pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach((png, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(sizes[i] % 256, e);
    header.writeUInt8(sizes[i] % 256, e + 1);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(png.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...pngs]);
}
