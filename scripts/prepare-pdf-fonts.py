from pathlib import Path
import json
import os
import sys
import zlib

_DLL_DIRECTORY = os.add_dll_directory(os.environ['FRIBIDI_DLL_DIR']) if sys.platform == 'win32' and os.environ.get('FRIBIDI_DLL_DIR') else None

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFont, features

EMOJI_SIZE = 128
EMOJI_FONT_SIZE = 109
EMOJI_REQUIRED = ["😀", "😂", "❤️", "🚀", "🎉", "👩‍💻", "👨‍👩‍👧‍👦", "1️⃣", "🇺🇸", "👍🏽", "🫫", "🫹", "🫺", "🫌", "🫝", "🛙", "🪋", "🪌", "🪍"]

def in_ranges(codepoint, ranges):
    return any(start <= codepoint <= end for start, end in ranges)

def instantiate(source, weight=400):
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

def subset_cjk(source, destination, label):
    font = instantiate(source)
    cmap = font.getBestCmap() or {}
    ranges = [
        (0x2500, 0x257F), (0x2E80, 0x2EFF), (0x2F00, 0x2FDF), (0x3000, 0x303F),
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
    required_box_drawing = {0x2550, 0x2551, 0x2554, 0x2557, 0x255A, 0x255D, 0x256C}
    missing_box_drawing = required_box_drawing.difference(unicodes)
    if missing_box_drawing:
        raise RuntimeError(label + " is missing required Box Drawing glyphs: " + ", ".join("U+" + format(point, "04X") for point in sorted(missing_box_drawing)))
    if len(unicodes) < 30000:
        raise RuntimeError(label + " has unexpectedly limited CJK coverage: " + str(len(unicodes)))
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
    print(label + ": " + str(len(unicodes)) + " Unicode mappings, " + str(Path(destination).stat().st_size) + " bytes")

def subset_mono_emoji(source, destination):
    ranges = [
        (0x20E3, 0x20E3), (0x2300, 0x23FF), (0x2600, 0x27FF),
        (0x2B00, 0x2BFF), (0x1F000, 0x1FAFF), (0x3297, 0x3299),
    ]
    font = instantiate(source)
    cmap = font.getBestCmap() or {}
    unicodes = {codepoint for codepoint in cmap if in_ranges(codepoint, ranges)}
    if len(unicodes) < 500:
        raise RuntimeError("The monochrome emoji font has unexpectedly limited Unicode coverage: " + str(len(unicodes)))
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
    print("Noto Emoji monochrome fallback: " + str(len(unicodes)) + " Unicode mappings, " + str(Path(destination).stat().st_size) + " bytes")

def parse_emoji_sequences(emoji_test):
    sequences = []
    for line in Path(emoji_test).read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or ";" not in line:
            continue
        encoded, status = line.split(";", 1)
        if status.split("#", 1)[0].strip() != "fully-qualified":
            continue
        sequence = "".join(chr(int(value, 16)) for value in encoded.strip().split())
        if sequence and sequence not in sequences:
            sequences.append(sequence)
    if len(sequences) < 3000:
        raise RuntimeError("Unicode emoji-test did not contain the expected fully-qualified RGI set: " + str(len(sequences)))
    return sequences

def build_color_emoji(source, emoji_test, output_dir):
    if not features.check_feature("raqm"):
        raise RuntimeError("Pillow must be built with libraqm/HarfBuzz to shape emoji ZWJ, flag, keycap and modifier sequences.")
    try:
        font = ImageFont.truetype(str(source), EMOJI_FONT_SIZE, layout_engine=ImageFont.Layout.RAQM)
    except Exception as error:
        raise RuntimeError("Noto Color Emoji could not be opened at its fixed bitmap strike size: " + str(error)) from error

    sequences = parse_emoji_sequences(emoji_test)
    missing = [sequence for sequence in EMOJI_REQUIRED if sequence not in sequences]
    if missing:
        raise RuntimeError("The pinned Unicode emoji data is missing regression sequences: " + repr(missing))

    shaped_sequences = ["👩‍💻", "👨‍👩‍👧‍👦", "1️⃣", "🇺🇸", "👍🏽"]
    for sequence in shaped_sequences:
        advance = font.getlength(sequence, direction="ltr")
        if advance > EMOJI_FONT_SIZE * 1.5:
            raise RuntimeError("HarfBuzz did not shape the complete emoji sequence as one glyph cluster: " +
                               sequence + " (advance " + str(advance) + ")")

    output = Path(output_dir)
    atlas_path = output / "NotoEmojiColor.rgba.zlib"
    manifest = {"version": 2, "unicodeVersion": "18.0", "width": EMOJI_SIZE, "height": EMOJI_SIZE, "colorSpace": "DeviceRGB", "alpha": "DeviceGray", "sequences": {}}
    required_colors = {"👩‍💻", "👨‍👩‍👧‍👦", "🇺🇸", "👍🏽", "🚀", "🫫", "🫝", "🪌"}
    with atlas_path.open("wb") as packed:
        for index, sequence in enumerate(sequences):
            tile = Image.new("RGBA", (EMOJI_SIZE, EMOJI_SIZE), (0, 0, 0, 0))
            draw = ImageDraw.Draw(tile)
            try:
                draw.text((EMOJI_SIZE / 2, EMOJI_SIZE / 2), sequence, font=font, embedded_color=True, anchor="mm", direction="ltr")
            except Exception as error:
                if sequence in EMOJI_REQUIRED:
                    raise RuntimeError("Could not shape/render required Unicode Emoji 18 sequence " + sequence + ": " + str(error)) from error
                continue
            alpha = tile.getchannel("A")
            if alpha.getbbox() is None:
                if sequence in EMOJI_REQUIRED:
                    raise RuntimeError("Noto Color Emoji did not render required Unicode Emoji 18 sequence " + sequence)
                continue
            rgb = tile.convert("RGB").tobytes()
            alpha_bytes = alpha.tobytes()
            colors = {rgb[offset:offset + 3] for offset in range(0, len(rgb), 3)
                      if alpha_bytes[offset // 3] > 0}
            if sequence in required_colors and len(colors) < 3:
                raise RuntimeError("Noto Color Emoji did not preserve color glyph layers for " + sequence)
            compressed_rgb = zlib.compress(rgb, 9)
            compressed_alpha = zlib.compress(alpha_bytes, 9)
            offset = packed.tell()
            packed.write(compressed_rgb)
            alpha_offset = packed.tell()
            packed.write(compressed_alpha)
            manifest["sequences"][sequence] = {
                "offset": offset, "length": len(compressed_rgb),
                "alphaOffset": alpha_offset, "alphaLength": len(compressed_alpha),
                "index": index
            }

    if len(manifest["sequences"]) < 3500:
        raise RuntimeError("Noto Color Emoji rendered too few Unicode 18 sequences: " +
                           str(len(manifest["sequences"])))

    Path(output / "NotoEmojiColor.json").write_text(
        json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8"
    )
    print("Noto Color Emoji: " + str(len(manifest["sequences"])) + "/" + str(len(sequences)) + " shaped Unicode 18.0 fully-qualified RGI sequences, " + str(atlas_path.stat().st_size) + " compressed bytes")

def main():
    if len(sys.argv) != 9:
        raise SystemExit("Usage: prepare-pdf-fonts.py <cjk-jp.ttf> <cjk-sc.ttf> <cjk-tc.ttf> <cjk-kr.ttf> <emoji-mono.ttf> <emoji-color.ttf> <emoji-test.txt> <output-dir>")
    cjk_jp, cjk_sc, cjk_tc, cjk_kr, emoji_mono, emoji_color, emoji_test, output = sys.argv[1:]
    output_dir = Path(output)
    output_dir.mkdir(parents=True, exist_ok=True)
    subset_cjk(cjk_jp, output_dir / "NotoSansCJK-Regular.ttf", "Noto Sans CJK JP")
    subset_cjk(cjk_sc, output_dir / "NotoSansCJKSC-Regular.ttf", "Noto Sans CJK SC")
    subset_cjk(cjk_tc, output_dir / "NotoSansCJKTC-Regular.ttf", "Noto Sans CJK TC")
    subset_cjk(cjk_kr, output_dir / "NotoSansCJKKR-Regular.ttf", "Noto Sans CJK KR")
    subset_mono_emoji(emoji_mono, output_dir / "NotoEmoji-Regular.ttf")
    build_color_emoji(emoji_color, emoji_test, output_dir)

if __name__ == "__main__":
    main()
