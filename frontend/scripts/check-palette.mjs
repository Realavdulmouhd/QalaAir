// Checks the colour tokens in src/styles/tokens.css, in light mode and in dark mode:
//   - WCAG 2.2 contrast of every text colour on every background it can sit on (AA, 4.5:1);
//   - WCAG 2.2 contrast of every mark colour (lines, dots, bars, icons) on those backgrounds (3:1);
//   - OKLab distance between the chart series colours, with normal vision (15 or more) and with
//     simulated protanopia, deuteranopia and tritanopia (8 or more).
// Prints one table per check and mode, and exits 1 if any row fails.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("../src/styles/tokens.css", import.meta.url)), "utf8");

function block(selector) {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block in tokens.css`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2].toLowerCase()]));
}

const MODES = { light: block(":root"), dark: block(':root[data-theme="dark"]') };
const BACKGROUNDS = ["bg", "surface", "raised"];
const TEXT = ["text", "muted", "primary", "secondary", "accent", "warning", "critical"];
// Hairlines (--line) are decoration, not marks a reader needs, so they are not held to 3:1.
const MARKS = ["primary", "secondary", "accent", "warning", "critical", "muted", "series-ref", "series-fc", "series-low"];
// Chart series in their fixed order: reference monitor, forecast, low-cost median.
const SERIES = ["series-ref", "series-fc", "series-low"];
const MIN_TEXT = 4.5;
const MIN_MARK = 3;
const MIN_NORMAL = 15;
const MIN_CVD = 8;

// Machado, Oliveira and Fernandes (2009), severity 1.0, applied to linear sRGB.
const CVD = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearRgb = (hex) => [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
const luminance = (rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
const contrast = (a, b) => {
  const [hi, lo] = [luminance(linearRgb(a)), luminance(linearRgb(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const simulate = (rgb, m) => m.map((r) => Math.min(1, Math.max(0, r[0] * rgb[0] + r[1] * rgb[1] + r[2] * rgb[2])));
const oklab = ([r, g, b]) => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
const distance = (a, b) => 100 * Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]));

let failed = false;
const row = (cells, pass) => {
  if (!pass) failed = true;
  return { ...cells, result: pass ? "pass" : "FAIL" };
};

for (const [mode, t] of Object.entries(MODES)) {
  for (const name of new Set([...BACKGROUNDS, ...TEXT, ...MARKS])) {
    if (!t[name]) {
      console.error(`Token --${name} missing in ${mode} mode`);
      process.exit(1);
    }
  }
  const pairs = (names, min) =>
    names.flatMap((n) => BACKGROUNDS.map((bg) => {
      const c = contrast(t[n], t[bg]);
      return row({ token: n, colour: t[n], on: bg, ratio: c.toFixed(2) }, c >= min);
    }));
  console.log(`\n${mode.toUpperCase()}: text on backgrounds (minimum ${MIN_TEXT}:1)`);
  console.table(pairs(TEXT, MIN_TEXT));
  console.log(`${mode.toUpperCase()}: marks on backgrounds (minimum ${MIN_MARK}:1)`);
  console.table(pairs(MARKS, MIN_MARK));
  console.log(`${mode.toUpperCase()}: OKLab distance x100 between series (normal >= ${MIN_NORMAL}, each deficiency >= ${MIN_CVD})`);
  const seriesPairs = SERIES.flatMap((a, i) => SERIES.slice(i + 1).map((b) => [a, b]));
  console.table(seriesPairs.flatMap(([a, b]) => {
    const [ra, rb] = [linearRgb(t[a]), linearRgb(t[b])];
    const normal = distance(ra, rb);
    return [
      row({ pair: `${a} / ${b}`, vision: "normal", distance: normal.toFixed(1) }, normal >= MIN_NORMAL),
      ...Object.entries(CVD).map(([vision, m]) => {
        const d = distance(simulate(ra, m), simulate(rb, m));
        return row({ pair: `${a} / ${b}`, vision, distance: d.toFixed(1) }, d >= MIN_CVD);
      }),
    ];
  }));
}

console.log(failed ? "Palette check failed." : "Palette check passed.");
process.exit(failed ? 1 : 0);
