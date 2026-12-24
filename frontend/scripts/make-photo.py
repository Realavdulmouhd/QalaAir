"""Make the two WebP copies of the History page photo from the Commons original.

Usage, from the repository root:
    uv run --no-project --with pillow python frontend/scripts/make-photo.py Smog_over_Almaty.jpg

Scales to 1600 and 800 pixels wide, keeps the aspect ratio and colours, and writes no EXIF, XMP
or ICC data. Source and licence: THIRD_PARTY_NOTICES.md.
"""

import sys
from pathlib import Path

from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "public" / "photos"
WIDTHS = (1600, 800)


def main(src: str) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as original:
        rgb = original.convert("RGB")
    for width in WIDTHS:
        height = round(rgb.height * width / rgb.width)
        resized = rgb.resize((width, height), Image.Resampling.LANCZOS)
        clean = Image.new("RGB", resized.size)
        clean.paste(resized)
        target = OUT / f"smog-over-almaty-{width}.webp"
        clean.save(target, "WEBP", quality=82, method=6)
        print(f"{target} {width}x{height}")


if __name__ == "__main__":
    main(sys.argv[1])
