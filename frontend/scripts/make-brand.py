"""Write the QalaAir logo files from one set of measurements.

Usage, from the repository root:
    uv run --no-project --with fonttools --with brotli python frontend/scripts/make-brand.py

The mark sits on a 48-unit grid with 4-unit strokes: a basin drawn as a low slope on the left,
a valley floor, and a ridge on the right that rises to a peak and falls behind it, as the
Zailiysky Alatau stands south of the city. One level line floats inside the basin for the layer of
air it holds. The small mark redraws it on a 16-unit grid with
2-unit strokes, so its floor and level line fall on whole pixels at 16 and 32 px.

The wordmark is "QalaAir" in IBM Plex Sans SemiBold, read from the site's own font file and
turned into outlines here, so the logo needs no font. PNG and ICO files come from
make-brand-png.mjs, which renders these SVGs. The header logo reads its paths from
src/components/logo-paths.ts, which this script also writes.
"""

import math
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FRONTEND = Path(__file__).resolve().parent.parent
BRAND = FRONTEND / "public" / "brand"
FONT = FRONTEND / "public" / "fonts" / "ibm-plex-sans-var.woff2"

PRIMARY = "#1E4D3B"
SECONDARY = "#1C7470"
DARK_PRIMARY = "#5FA884"
DARK_SECONDARY = "#4FB3AC"

# Mark, 48-unit grid.
VALLEY = "M3 21L15 35H29L37 13L45 25"
LEVEL = "M14 27H27"
STROKE = 4
# Small mark, 16-unit grid.
SMALL_VALLEY = "M1 7L5 12H10L13 4L15 7"
SMALL_LEVEL = "M5 9H9"
SMALL_STROKE = 2

WORD = "QalaAir"
CAP_HEIGHT = 22  # grid units: the capitals reach from the valley floor to the peak
BASELINE = 35  # on the valley floor
TRACKING = 8  # font units added between letters, for small sizes
GAP = 12  # grid units between mark and wordmark


def wordmark() -> tuple[str, float]:
    """Outline of the word, baseline at y=0, and its advance width, in grid units."""
    font = instantiateVariableFont(TTFont(FONT), {"wght": 600})
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    scale = CAP_HEIGHT / font["OS/2"].sCapHeight
    pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
    x = 0.0
    for ch in WORD:
        name = cmap[ord(ch)]
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, x * scale, 0)))
        x += glyphs[name].width + TRACKING
    return pen.getCommands(), (x - TRACKING) * scale


def svg(width: float, height: float, body: str, title: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {_n(width)} {_n(height)}" '
        f'width="{_n(width)}" height="{_n(height)}" role="img" aria-labelledby="t">\n'
        f"<title id=\"t\">{title}</title>\n{body}\n</svg>\n"
    )


def _n(v: float) -> str:
    return f"{v:.2f}".rstrip("0").rstrip(".")


def mark_paths(valley: str, level: str, stroke: int, colours: tuple[str, str], dx: float = 0) -> str:
    move = f' transform="translate({_n(dx)} 0)"' if dx else ""
    return (
        f'<g fill="none" stroke-width="{stroke}" stroke-linejoin="miter" stroke-linecap="butt"{move}>'
        f'<path d="{valley}" stroke="{colours[0]}"/><path d="{level}" stroke="{colours[1]}"/></g>'
    )


def main() -> None:
    word, word_w = wordmark()
    BRAND.mkdir(parents=True, exist_ok=True)
    colour = (PRIMARY, SECONDARY)
    mono = ("currentColor", "currentColor")

    files = {
        "qalaair-mark.svg": svg(48, 48, mark_paths(VALLEY, LEVEL, STROKE, colour), "QalaAir"),
        "qalaair-mark-mono.svg": svg(48, 48, mark_paths(VALLEY, LEVEL, STROKE, mono), "QalaAir"),
        "qalaair-mark-small.svg": svg(16, 16, mark_paths(SMALL_VALLEY, SMALL_LEVEL, SMALL_STROKE, colour), "QalaAir"),
    }
    width = math.ceil(48 + GAP + word_w)
    for name, cols, fill in (("qalaair-logo.svg", colour, PRIMARY), ("qalaair-logo-mono.svg", mono, "currentColor")):
        body = mark_paths(VALLEY, LEVEL, STROKE, cols) + (
            f'\n<path fill="{fill}" transform="translate({_n(48 + GAP)} {BASELINE})" d="{word}"/>'
        )
        files[name] = svg(width, 48, body, "QalaAir")
    stacked_w = 2 * math.ceil((max(48, word_w) + 8) / 2)
    mark_x = (stacked_w - 48) / 2
    word_x = (stacked_w - word_w) / 2
    body = mark_paths(VALLEY, LEVEL, STROKE, colour, mark_x) + (
        f'\n<path fill="{PRIMARY}" transform="translate({_n(word_x)} {48 + 12 + CAP_HEIGHT})" d="{word}"/>'
    )
    files["qalaair-logo-stacked.svg"] = svg(stacked_w, 48 + 12 + CAP_HEIGHT + 8, body, "QalaAir")
    for name, text in files.items():
        (BRAND / name).write_text(text, encoding="utf-8")
    # The tab icon follows the browser's colour scheme, so it stays visible on a dark tab bar.
    icon = svg(
        16,
        16,
        "<style>.v{stroke:%s}.l{stroke:%s}@media (prefers-color-scheme:dark){.v{stroke:%s}.l{stroke:%s}}</style>\n"
        '<g fill="none" stroke-width="%d" stroke-linejoin="miter" stroke-linecap="butt">'
        '<path class="v" d="%s"/><path class="l" d="%s"/></g>'
        % (PRIMARY, SECONDARY, DARK_PRIMARY, DARK_SECONDARY, SMALL_STROKE, SMALL_VALLEY, SMALL_LEVEL),
        "QalaAir",
    )
    (FRONTEND / "public" / "icon.svg").write_text(icon, encoding="utf-8")
    # The header draws the logo inline, so its inks follow the light or dark theme.
    module = (
        "// Written by scripts/make-brand.py from the brand measurements. Do not edit by hand.\n"
        f'export const VALLEY = "{VALLEY}";\n'
        f'export const LEVEL = "{LEVEL}";\n'
        f"export const STROKE = {STROKE};\n"
        f'export const WORDMARK = "{word}";\n'
        f"export const WORDMARK_X = {48 + GAP};\n"
        f"export const WORDMARK_BASELINE = {BASELINE};\n"
        f"export const LOGO_WIDTH = {width};\n"
    )
    (FRONTEND / "src" / "components" / "logo-paths.ts").write_text(module, encoding="utf-8")
    print(f"wrote {len(files)} files to {BRAND.relative_to(FRONTEND.parent)}; wordmark {word_w:.1f} units wide")


if __name__ == "__main__":
    main()
