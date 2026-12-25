"""Check that font files hold a glyph for every character the site writes.

Usage, from the repository root:
    uv run --no-project --with fonttools --with brotli python frontend/scripts/check-glyphs.py [FONT ...]

With no arguments it checks the fonts the site ships, in frontend/public/fonts/. The text comes
from the three dictionaries, the About page and the Kazakh letters that a Cyrillic font may
lack. Exits 1 when any font misses a character.
"""

import sys
from pathlib import Path

from fontTools.ttLib import TTFont

FRONTEND = Path(__file__).resolve().parent.parent
TEXT_FILES = [
    FRONTEND / "src" / "i18n" / "en.ts",
    FRONTEND / "src" / "i18n" / "ru.ts",
    FRONTEND / "src" / "i18n" / "kk.ts",
    FRONTEND / "src" / "content" / "about.ts",
]
KAZAKH = "ӘәҒғҚқҢңӨөҰұҮүҺһІі"
# The mono face sets figures, units, times and IDs. Greek appears only in prose (ρ for
# Spearman's rank correlation), which is set in the sans.
MONO_EXEMPT = set("ρ")


def needed() -> set[str]:
    chars = set(KAZAKH)
    for path in TEXT_FILES:
        chars |= {c for c in path.read_text(encoding="utf-8") if c.isprintable() and not c.isspace()}
    return chars


def missing(font: Path, chars: set[str]) -> list[str]:
    cmap = TTFont(font).getBestCmap()
    return sorted(c for c in chars if ord(c) not in cmap)


def main(paths: list[str]) -> int:
    fonts = [Path(p) for p in paths] or sorted((FRONTEND / "public" / "fonts").glob("*.woff2"))
    chars = needed()
    print(f"{len(chars)} characters from {len(TEXT_FILES)} files and the Kazakh letters {KAZAKH}")
    failed = 0
    for font in fonts:
        gaps = missing(font, chars - MONO_EXEMPT if "mono" in font.name.lower() else chars)
        if gaps:
            failed += 1
            shown = " ".join(f"{c} U+{ord(c):04X}" for c in gaps[:40])
            print(f"FAIL {font.name}: {len(gaps)} missing: {shown}")
        else:
            print(f"ok   {font.name}: none missing")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
