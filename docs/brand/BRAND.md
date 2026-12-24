# QalaAir brand guide

## The mark

The mark is a cross section of the Almaty basin: a low slope on the left, the valley floor where
the city sits, and a ridge on the right that rises to a peak and falls behind it, for the
Zailiysky Alatau south of the city. One level line floats inside the basin. It stands for the
layer of air the basin holds on still winter days, which is when PM2.5 in Almaty is worst.

`concepts.svg` shows the three concepts drawn before this one was chosen, with the reasons for
their order:

1. Basin, built. It names the place and the problem in one shape and stays two strokes at 16 px.
2. Airflow over contour. Its three lines merge below 24 px, and wind over a ridge says little
   about air that does not move.
3. Observatory lens. Clear at any size, but it could belong to any instrument maker.

## Grid and construction

| Version | Grid | Stroke | Paths |
|---|---|---|---|
| Mark | 48 × 48 units | 4 units | valley `M3 21L15 35H29L37 13L45 25`, level `M14 27H27` |
| Small mark, 16 and 32 px | 16 × 16 units | 2 units | valley `M1 7L5 12H10L13 4L15 7`, level `M5 9H9` |

Joins are mitred and ends are cut square to the stroke (butt caps). The valley floor and the level
line are horizontal, so at 16 and 32 px they fall on whole pixels. There are no curves.

The wordmark is "QalaAir" in IBM Plex Sans SemiBold (weight 600), the site's own UI font, with 8
font units of extra tracking. Its capitals are 22 grid units tall with the baseline on the valley
floor (y = 35). In the horizontal logo the wordmark starts 12 units right of the mark's box.
`frontend/scripts/make-brand.py` reads the font file, draws the letters as outlines and writes
every SVG, so the logo needs no font to display. `frontend/scripts/make-brand-png.mjs` renders the
PNG and ICO files from those SVGs.

## Files

`frontend/public/brand/`

| File | Use |
|---|---|
| `qalaair-mark.svg` | the mark in colour |
| `qalaair-logo.svg` | mark and wordmark side by side; the homepage header |
| `qalaair-logo-stacked.svg` | mark above wordmark, for square spaces |
| `qalaair-mark-mono.svg`, `qalaair-logo-mono.svg` | one colour, `currentColor`, for any ink |
| `qalaair-mark-small.svg` | the 16-unit drawing for 16 to 32 px |
| `qalaair-mark-512.png`, `qalaair-mark-1024.png`, `qalaair-logo-1200.png` | transparent rasters for documents |

`frontend/public/`: `favicon.ico` (16, 32 and 48 px), `icon.svg` (follows the browser's light or
dark scheme), `apple-touch-icon.png` (180 px), `icon-192.png`, `icon-512.png`,
`icon-maskable-512.png` (the mark kept inside the central circle of 80% diameter), and
`manifest.webmanifest`.

`sizes.png` in this folder shows the mark at 16, 24, 32, 64, 128 and 512 px on both page colours.
The small drawing is used up to 32 px and the full mark from 64 px.

## Colour

| Part | Light mode | Dark mode |
|---|---|---|
| Valley, ridge and wordmark | primary `#1E4D3B` | primary `#5FA884` |
| Level line | secondary `#1C7470` | secondary `#4FB3AC` |
| Page behind it | bg `#F7F6F2` | bg `#0E1412` |

Every value comes from the site's token file, `frontend/src/styles/tokens.css`. On a photo or a
colour outside the palette, use a mono file in a single ink that passes WCAG AA against it.

## Space and size

- Clear space on every side: 8 grid units, a sixth of the mark's height.
- Smallest sizes: the small mark at 16 px, the full mark at 40 px, the horizontal logo at 24 px
  tall.
- The homepage header uses the horizontal logo. The dashboard bar uses the mark alone.

## Do not

- Redraw the mark with curves, rounded ends or a different stroke weight.
- Put the level line outside the basin, or colour it in an air-quality category colour.
- Add an icon set's glyph to the mark or the wordmark. Interface icons are Lucide; the logo is not.
- Set the wordmark in another font, add effects to it, or stretch it.
- Use gradients, glows or shadows on any part of the logo.
