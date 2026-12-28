# Interface design

## Intent

QalaAir should read like the data pages of a public research institute: quiet, exact and easy
to check. A visitor should see within seconds what was measured, where, when and how old it is,
and what the site cannot tell them. Measured values, modelled values and gaps never look alike.

## Tokens

Every colour, size and space lives in `frontend/src/styles/tokens.css`, once per theme. Light is
the default. The dark theme is set by `data-theme="dark"` on `<html>`, chosen with the switch in
the header and kept in `localStorage` under `qalaair-theme`. A small inline script, carrying the
page's CSP nonce, sets the attribute before the first paint, so there is no flash of the wrong
theme.

### Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F7F6F2` | `#0E1412` | Page |
| `--surface` | `#EEEDE8` | `#151D1A` | Bands, hover, empty grid cells |
| `--raised` | `#FFFFFF` | `#1B2521` | Cards, tables, chart plots |
| `--line` | `#D9D7CF` | `#2A3631` | 1 px hairlines |
| `--text` | `#17201C` | `#E6EBE8` | Text |
| `--muted` | `#56625C` | `#9BA9A2` | Secondary text, axis labels |
| `--primary` | `#1E4D3B` | `#5FA884` | Logo, active navigation, reference monitor |
| `--secondary` | `#1C7470` | `#4FB3AC` | Logo level line, secondary marks |
| `--accent` | `#2E6DAE` | `#6FA7E0` | Links, focus ring, forecast |
| `--warning` | `#94600F` | `#E0A23C` | Delayed or partial data, air-quality amber |
| `--critical` | `#A3322B` | `#E06A60` | Stale data, errors, air-quality red |

One value differs from the brief: light `--warning` is `#94600F`, not `#A86A12`, because
`#A86A12` reached only 3.78:1 as text on `--surface`. `#94600F` gives 4.55:1.

Chart series use three more tokens, in a fixed order that never changes with a filter:
`--series-ref` (reference monitor, the primary green), `--series-fc` (forecast, the accent blue;
lighter in dark mode, `#C2D8F5`) and `--series-low` (low-cost median, a neutral grey). The brand
greens and teal sit too close together to tell apart as lines, which is why the third series is
grey. The 80% interval is the forecast colour at low opacity (`--band`).

PM levels in heat grids, stripes and the calendar use one sequential ramp, `--ramp-0` to
`--ramp-5`, from pale sand to dark brown-red, chosen again for each theme. The U.S. EPA category
colours (`--aqi-*`) appear only in chips, legends and the map's scale bar, always beside the
category name. Red and amber appear only for air quality or data health. There are no gradients
on text, no glows and no shadows except on the floating map panels.

### Type

IBM Plex Sans for text and IBM Plex Mono for figures, both self-hosted as woff2 with
`font-display: swap` under the SIL Open Font License (`frontend/public/fonts/OFL.txt`). Plex Sans
was chosen because it covers every letter the site prints in English, Russian and Kazakh,
including ә ғ қ ң ө ұ ү һ і; `frontend/scripts/check-glyphs.py` reads the font files with
fontTools and fails if any character in the three strings files is missing.

| Step | Use |
|---|---|
| 12, 13 | Labels in mono with 0.06 to 0.08 em tracking, chart text, table headers. Nothing on the site is smaller than 12 px, at any width |
| 14 | Notes, table cells |
| 16 | Body |
| 18, 22 | h3, h2 |
| 36 | h1 |
| 48, 64 | Homepage headline, the snapshot value |

Figures use Plex Mono with tabular numerals, so columns line up and values do not jump when they
change.

### Space and shape

- 4 px grid: 4, 8, 12, 16, 24, 32, 48, 64, 96 px (`--s1` to `--s9`).
- Content 1280 px wide with a 24 px gutter. The dashboard uses the full window width.
- Cards: radius 12, 1 px hairline, no shadow. Controls: radius 8.
- Motion: 200 ms for hover and focus changes. With reduced motion set, `--motion` is 0 and the
  map timeline steps one hour per press instead of playing.
- Icons are Lucide, imported one by one. The logo never uses an icon.

## The logo

See `docs/brand/BRAND.md`. The homepage header shows the full logo; the dashboard bar shows the
mark alone.

## Pages

- **Header.** Sticky. Overview, Map, Forecast, History, Methodology, About, then EN, RU and KZ and
  the theme switch. Every item stays on screen at 390 px; the links wrap to a second row rather
  than hide behind a menu.
- **Homepage.** In order: the headline and a snapshot of the newest reference reading with its
  age; the map; the latest table and 72 hour lines for PM2.5 and PM10; the forecast; history;
  weather; coverage and data quality; methodology and sources.
- **Dashboard.** `/dashboard/<section>`, ten sections, a sidebar that folds to icons and keeps
  every name for screen readers. The top bar holds the pollutant, the period (24 h, 72 h, 7 d,
  30 d, 1 y, custom), the standard (WHO 2021 or US EPA AQI) and Download data. All of them are
  links, so every view has an address and works without JavaScript.
- **Forecast.** Tabs for 1, 2 and 3 days ahead and one chart with all three. Issue time, newest
  input age, model and version, training period and train date sit above the chart. The
  evaluation table has a row per model, including persistence and seasonal naive.

## Widgets and their five states

Every widget is one of:

| State | What it shows |
|---|---|
| Loading | The title and a grey box of the final height, with `aria-busy` |
| Ready | The chart or table |
| Partial | The part that exists, and a notice naming what is missing, in words |
| Stale | The data, a Stale tag with its age, and the time of the last good reading |
| Error | The title and a notice saying the API could not be reached; nothing is drawn in its place |

No widget shows a zero, a bare dash or an old number without its age where data is missing.

## Charts

Apache ECharts, imported from `echarts/core` with only the charts and components used, plus the
`aria` component. Charts read their colours from the tokens when they mount and again when the
theme changes.

- 2 px lines, hairline grid, the unit above the plot.
- A legend under every chart with two series or more. Each key shows the line style and marker:
  solid with a circle for measured, dashed with a square for forecast, a block for the interval.
- Lines break at missing data. A measured point with no neighbour gets its own marker.
- No smoothing: every line runs straight between measured values.
- A tooltip gives the value, unit, time and source on hover or tap.
- Every chart has a "Show as table" switch with the same numbers.
- Reference lines: the WHO 2021 guideline (15 µg/m³ PM2.5 and 45 µg/m³ PM10, 24 h) or the EPA
  category edges, by the standard chosen.

## Map

MapLibre GL with the OpenFreeMap Positron style in light mode and its dark style in dark mode.
If the tile host cannot be reached, the map says so and still draws every station. The reference
monitor is a rounded chip with its value; low-cost sensors are small squares marked low-cost and
uncorrected; the weather station is a ring. Every marker is a button with a full name, so Tab and
Enter reach every station. A layer panel and a legend with the EPA scale bar float over the map;
they are the only things on the site with a shadow. No surface is drawn between stations.

## Palette check

`frontend/scripts/check-palette.mjs` (`npm run check:palette`, run in CI) reads `tokens.css` and
fails the build when, in either theme:

| Check | Limit |
|---|---|
| WCAG contrast of text tokens on `--bg`, `--surface` and `--raised` | 4.5:1 |
| WCAG contrast of marks and series on the same | 3:1 |
| OKLab distance ×100 between series, normal vision | 15 |
| Same, under simulated protanopia, deuteranopia and tritanopia (Machado et al. 2009) | 8 |

Series distances for the current tokens:

```text
LIGHT: OKLab distance x100 between series (normal >= 15, each deficiency >= 8)
┌─────────┬───────────────────────────┬────────────────┬──────────┬────────┐
│ (index) │ pair                      │ vision         │ distance │ result │
├─────────┼───────────────────────────┼────────────────┼──────────┼────────┤
│ 0       │ 'series-ref / series-fc'  │ 'normal'       │ '19.6'   │ 'pass' │
│ 1       │ 'series-ref / series-fc'  │ 'protanopia'   │ '20.0'   │ 'pass' │
│ 2       │ 'series-ref / series-fc'  │ 'deuteranopia' │ '18.8'   │ 'pass' │
│ 3       │ 'series-ref / series-fc'  │ 'tritanopia'   │ '15.9'   │ 'pass' │
│ 4       │ 'series-ref / series-low' │ 'normal'       │ '24.3'   │ 'pass' │
│ 5       │ 'series-ref / series-low' │ 'protanopia'   │ '22.5'   │ 'pass' │
│ 6       │ 'series-ref / series-low' │ 'deuteranopia' │ '23.9'   │ 'pass' │
│ 7       │ 'series-ref / series-low' │ 'tritanopia'   │ '24.4'   │ 'pass' │
│ 8       │ 'series-fc / series-low'  │ 'normal'       │ '15.4'   │ 'pass' │
│ 9       │ 'series-fc / series-low'  │ 'protanopia'   │ '13.4'   │ 'pass' │
│ 10      │ 'series-fc / series-low'  │ 'deuteranopia' │ '16.5'   │ 'pass' │
│ 11      │ 'series-fc / series-low'  │ 'tritanopia'   │ '11.5'   │ 'pass' │
└─────────┴───────────────────────────┴────────────────┴──────────┴────────┘

DARK: OKLab distance x100 between series (normal >= 15, each deficiency >= 8)
┌─────────┬───────────────────────────┬────────────────┬──────────┬────────┐
│ (index) │ pair                      │ vision         │ distance │ result │
├─────────┼───────────────────────────┼────────────────┼──────────┼────────┤
│ 0       │ 'series-ref / series-fc'  │ 'normal'       │ '22.8'   │ 'pass' │
│ 1       │ 'series-ref / series-fc'  │ 'protanopia'   │ '20.4'   │ 'pass' │
│ 2       │ 'series-ref / series-fc'  │ 'deuteranopia' │ '21.0'   │ 'pass' │
│ 3       │ 'series-ref / series-fc'  │ 'tritanopia'   │ '20.6'   │ 'pass' │
│ 4       │ 'series-ref / series-low' │ 'normal'       │ '16.2'   │ 'pass' │
│ 5       │ 'series-ref / series-low' │ 'protanopia'   │ '16.8'   │ 'pass' │
│ 6       │ 'series-ref / series-low' │ 'deuteranopia' │ '14.4'   │ 'pass' │
│ 7       │ 'series-ref / series-low' │ 'tritanopia'   │ '15.9'   │ 'pass' │
│ 8       │ 'series-fc / series-low'  │ 'normal'       │ '34.8'   │ 'pass' │
│ 9       │ 'series-fc / series-low'  │ 'protanopia'   │ '35.3'   │ 'pass' │
│ 10      │ 'series-fc / series-low'  │ 'deuteranopia' │ '34.4'   │ 'pass' │
│ 11      │ 'series-fc / series-low'  │ 'tritanopia'   │ '34.3'   │ 'pass' │
└─────────┴───────────────────────────┴────────────────┴──────────┴────────┘
```

The closest pairs are forecast against low-cost under tritanopia in light mode (11.5) and
reference against low-cost under deuteranopia in dark mode (14.4). Colour is never the only cue:
the forecast is dashed with square markers, the low-cost median is grey and dashed on charts
that have no forecast, and every series is named in the legend.

## Accessibility

- WCAG 2.2 AA, checked by axe in CI on every page in both themes at 390, 768 and 1440 px.
- The map, its timeline and the sidebar work by keyboard. Every chart has a table view.
- No page scrolls sideways at 390 px; wide tables scroll inside their own frame, which takes focus.
- Navigation and every dashboard control work without JavaScript.

## Languages

English is the default, at the root. Russian is under `/ru` and Kazakh under `/kk`, with strings in
`frontend/src/i18n/`. Numbers and dates follow each locale; data values and units are the same in
every language. Times are Almaty time, marked UTC+5 once per view. The About text stays in
English.

## Gaps

- The Russian and Kazakh strings have not been checked by a native speaker.
