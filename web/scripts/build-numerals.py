"""Builds src/theme/fonts/seatview-numerals.woff2: two repaired glyphs.

In Big Shoulders Stencil the stencil cut separates the right arm of "4" and the
foot of "L" from their stems, so a painted "4" reads as "4." and "L" as "I.".
Here both parts touch the stem again (the cut left of the "4" stem stays). The
font holds only these two glyphs; everything else comes from the original face,
which follows it in the font stack (src/theme/index.ts).

Source: Big Shoulders Stencil, SIL Open Font License 1.1 (see fonts/OFL.md).

    pip install fonttools brotli
    python scripts/build-numerals.py <BigShouldersStencil variable font, ttf or woff2>
"""

import sys
from pathlib import Path

from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

OUT = Path(__file__).resolve().parent.parent / "src/theme/fonts/seatview-numerals.woff2"

font = instantiateVariableFont(TTFont(sys.argv[1]), {"wght": 800})
subset = Subsetter(Options(layout_features=[], hinting=False))
subset.populate(text="4L")
subset.subset(font)

# Outlines at weight 800 in font units, clockwise. Cap height is 1600.
SHAPES = {
    "4": [
        # Left arm with the diagonal, as in the original.
        [(44, 413), (44, 645), (221, 1093), (494, 1093), (315, 657), (412, 657), (412, 413)],
        # Stem and right arm in one piece.
        [(537, 0), (537, 1600), (804, 1600), (804, 657), (1051, 657), (1051, 413), (804, 413), (804, 0)],
    ],
    "L": [[(102, 0), (102, 1600), (381, 1600), (381, 246), (771, 246), (771, 0)]],
}
cmap = font.getBestCmap()
for char, contours in SHAPES.items():
    pen = TTGlyphPen(None)
    for points in contours:
        pen.moveTo(points[0])
        for p in points[1:]:
            pen.lineTo(p)
        pen.closePath()
    font["glyf"][cmap[ord(char)]] = pen.glyph()

for record in font["name"].names:
    if record.nameID in (1, 4, 16):
        record.string = "Seatview Numerals"
    elif record.nameID == 6:
        record.string = "SeatviewNumerals"

OUT.parent.mkdir(parents=True, exist_ok=True)
font.flavor = "woff2"
font.save(OUT)
print(OUT, OUT.stat().st_size, "bytes")
