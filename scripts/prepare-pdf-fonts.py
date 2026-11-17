from pathlib import Path
import sys

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

EMOJI_RANGES = [
    (0x20E3, 0x20E3), (0x2300, 0x23FF), (0x2600, 0x27FF), (0x2B00, 0x2BFF),
    (0x1F000, 0x1FAFF), (0x3297, 0x3299),
]

def in_ranges(codepoint, ranges):
    return any(start <= codepoint <= end for start, end in ranges)

def instantiate(source, weight):
    font = TTFont(source)
    if "glyf" not in font or "CFF " in font or "CFF2" in font:
        raise RuntimeError("The PDF fallback font must use TrueType outlines.")
    if "fvar" in font:
        axes = {
            axis.axisTag: weight if axis.axisTag == "wght" else axis.defaultValue
            for axis in font["fvar"].axes
        }
        if axes:
            font = instantiateVariableFont(font, axes, inplace=True, optimize=True)
    return font

def build_cjk(source, destination):
    font = instantiate(source, 400)
    cmap = font.getBestCmap() or {}
    ranges = [
        (0x2E80, 0x2EFF), (0x2F00, 0x2FDF), (0x3000, 0x303F),
        (0x3040, 0x30FF), (0x3100, 0x312F), (0x3130, 0x318F),
        (0x31A0, 0x31FF), (0x3200, 0x32FF), (0x3300, 0x33FF),
        (0x3400, 0x4DBF), (0x4E00, 0x9FFF), (0xA960, 0xA97F),
        (0xAC00, 0xD7AF), (0xD7B0, 0xD7FF), (0xF900, 0xFAFF),
        (0xFE30, 0xFE4F), (0xFF00, 0xFFEF), (0x20000, 0x2A6DF),
        (0x2A700, 0x2B73F), (0x2B740, 0x2B81F), (0x2B820, 0x2CEAF),
        (0x2CEB0, 0x2EBEF), (0x2EBF0, 0x2EE5F), (0x30000, 0x3134F),
        (0x31350, 0x323AF),
    ]
    unicodes = {codepoint for codepoint in cmap if in_ranges(codepoint, ranges)}
    if len(unicodes) < 30000:
        raise RuntimeError("The downloaded CJK font has unexpectedly limited character coverage: " + str(len(unicodes)))
    options = Options()
    options.recommended_glyphs = True
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6]
    options.name_legacy = True
    options.name_languages = [0x0409]
    subsetter = Subsetter(options=options)
    subsetter.populate(unicodes=unicodes)
    subsetter.subset(font)
    font.flavor = None
    font.save(destination, reorderTables=True)
    print("Noto Sans CJK regular: " + str(len(unicodes)) + " Unicode mappings, " + str(Path(destination).stat().st_size) + " bytes")

def build_emoji(source, destination):
    font = instantiate(source, 400)
    cmap = font.getBestCmap() or {}
    unicodes = {codepoint for codepoint in cmap if in_ranges(codepoint, EMOJI_RANGES)}
    if len(unicodes) < 500:
        raise RuntimeError("The downloaded emoji font has unexpectedly limited character coverage: " + str(len(unicodes)))
    options = Options()
    options.recommended_glyphs = True
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6]
    options.name_legacy = True
    options.name_languages = [0x0409]
    subsetter = Subsetter(options=options)
    subsetter.populate(unicodes=unicodes)
    subsetter.subset(font)
    font.flavor = None
    font.save(destination, reorderTables=True)
    print("Noto Emoji regular: " + str(len(unicodes)) + " Unicode mappings, " + str(Path(destination).stat().st_size) + " bytes")

def main():
    if len(sys.argv) != 4:
        raise SystemExit("Usage: prepare-pdf-fonts.py <cjk-source.ttf> <emoji-source.ttf> <output-dir>")
    cjk_source, emoji_source, output = sys.argv[1:]
    output_dir = Path(output)
    output_dir.mkdir(parents=True, exist_ok=True)
    build_cjk(cjk_source, output_dir / "NotoSansCJK-Regular.ttf")
    build_emoji(emoji_source, output_dir / "NotoEmoji-Regular.ttf")

if __name__ == "__main__":
    main()
