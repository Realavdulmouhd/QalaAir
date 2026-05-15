# Interface design

## Intent

QalaAir should read like a careful data desk: a cool, quiet page, one plain typeface, and colour
kept for data. Anyone who opens it should see within seconds what was measured, how old it is,
and how sure the numbers are.

## Palette: Glacier

Light surfaces with a blue-grey cast, dark slate ink, one teal accent for links and focus.
Sections are separated by rules and space, not shadows or boxes. No gradients.

| Token | Value | Use |
|---|---|---|
| `--paper` | `#eef1f3` | Page background |
| `--paper-raised` | `#f8fafb` | Header, notices, popups |
| `--paper-sunk` | `#e2e7ea` | Row hover, map background |
| `--ink` | `#0e1a24` | Main text, measured line on the forecast chart |
| `--ink-2` | `#33424f` | Secondary text |
| `--ink-3` | `#56636f` | Faintest text: 5.4:1 on paper, 4.9:1 on the sunk surface |
| `--rule`, `--rule-strong` | `#c9d1d7`, `#8d99a3` | Hairlines and section rules |
| `--accent` | `#0b5d7a` | Links, focus ring, current navigation item |

Every text token meets 4.5:1 on all three surfaces.

### Series colours

Three categorical slots, assigned in this order and always to the same meaning:

| Slot | Colour | Meaning | Second cue |
|---|---|---|---|
| 1 | `#2457a6` | Reference monitor, model output | Circle marker; dashed line for a forecast |
| 2 | `#a77700` | Low-cost sensors | Diamond marker in charts; hollow ring on the map |
| 3 | `#7a1f4b` | Weather station | Small filled dot with a light outline on the map |

The set was checked with the dataviz palette validator against `--paper`, every pair, not only
neighbours (`validate_palette.js "#2457a6,#a77700,#7a1f4b" --mode light --surface "#eef1f3"
--pairs all`):

- Colour-blind separation: worst pair `#7a1f4b` and `#2457a6`, OKLab ΔE 15.4 (deuteranopia);
  tritanopia 20.9. Target is 8 or more.
- Normal vision: worst pair ΔE 21.2.
- Contrast with the page: all three at least 3:1.
- Lightness band: `#7a1f4b` is darker than the band the validator prefers (L 0.40). It is kept
  because it separates from the blue under every colour-vision type, and it never carries
  meaning alone.

An earlier magenta, `#a23c8f`, sat only ΔE 3.9 from the blue under protanopia. A check of
adjacent pairs missed it, because the two were not neighbours in the list; checking all pairs
is now the rule.

### Colour is never the only cue

- Chart legends draw each series with its line style and its marker, and the tooltip marks the
  hovered point with the same shape.
- Measured values are solid lines; forecasts are dashed. Interval bands are a light fill.
- On the map, size, fill and outline separate the three station classes.
- AQI categories use the official U.S. EPA colours for the swatch only, always next to the
  category name. No chart, line or map marker uses an AQI colour.
- Status tags (live, delayed, stale) carry a word and a filled or hollow dot.

## Type

IBM Plex Sans (400, 500, 600) for everything, IBM Plex Mono (400) for numbers in table cells
and coordinates. Tabular numerals throughout, so columns of figures align. The fonts are
served by the app from `frontend/public/fonts/`, Latin, Latin Extended and Greek subsets, with
their licence in `OFL.txt` (SIL Open Font License 1.1). The build and the pages make no request
to a font host.

Headings are plain names of what the page holds: "PM2.5 in Almaty", "Forecast", "Map of
stations", "Data quality". No tag lines above headings and no all-caps labels.

## Layout

- The header holds the mark, the name and one line of tagline, which hides below 860 px.
- The overview's notice reads "Last reading: {date}", with the date taken from the newest
  reading the API reports, in Almaty time. The notice box is as wide as its text, up to 60 rem.
- The NowCast figure, its AQI category and the AQI text after it sit on one baseline.
- Every chart puts its unit above the plot, left-aligned, never inside the axis.

## Charts

Hand-built SVG in one component, `TimeChart.tsx`: lines, interval bands, reference lines, a
crosshair tooltip that snaps to the nearest point, and a table view under every chart.

- Lines break at missing data and never bridge a gap.
- A measured point with no measured neighbour on either side gets a dot of radius 2, so a lone
  day is visible instead of vanishing.
- A one-day interval band is drawn as a bar one time step wide, at least 5 chart units (about
  2 px on a phone).
- WHO guideline values are dashed reference lines labelled in the legend, not in the plot.

## Map

MapLibre GL with the OpenFreeMap basemap. If the tile host cannot be reached, the map falls back
to a plain background and still draws every station. Clicking a station opens a popup with its
name, operator, last PM2.5 value (0.0 is shown as a value), its time and its status. No
pollution surface is drawn between stations.

## The mark

A square frame, a horizontal lid line, a mountain ridge below it and one dot under the ridge.
The ridge is the Ile Alatau above Almaty; the lid is the winter temperature inversion that holds
smoke over the city; the dot is a measuring point. Strokes only, so it holds at 16 px and prints
in one colour. It is also the favicon.

## Accessibility

- WCAG 2.2 AA, checked by axe on every page, at 1360 px and 390 px, in CI.
- Scrollable tables take keyboard focus. Every chart has a table view.
- Navigation works without JavaScript; only the map and chart tooltips need it.
- No horizontal scrolling at 390 px.
- Links in table cells have a 24 px target (WCAG 2.5.8).

## When extending

Use the tokens in `globals.css`. A fourth series needs a new slot checked against all existing
pairs. If there is no data, show the empty state and say why.

## Gaps

- English only. Kazakh and Russian need translation and the Cyrillic font subsets.
- No dark theme yet. It needs its own validated palette.
