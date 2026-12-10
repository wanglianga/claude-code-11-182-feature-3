#!/usr/bin/env python3
"""
字体覆盖证据生成器（不参与应用运行时）。

检查 public/fonts 下的两个阿拉伯字体：
- arabic-fallback-*.woff2（备用字体，Noto Sans Arabic）：必须覆盖
  src/i18n/strings.ts 中实际出现的全部阿拉伯字符（保证完整字形）；
- arabic-detail-*.woff2（晚到的细节字体，Noto Kufi Arabic）：其 cmap
  必须包含当前页面未使用的阿拉伯字符（即“含当前页不用字符”）。

输出 reports/font-coverage.json。需要 fontTools + brotli：
  pip install --target /tmp/pylibs fonttools brotli -i https://pypi.tuna.tsinghua.edu.cn/simple
  PYTHONPATH=/tmp/pylibs python3 scripts/font-audit.py
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FONT_DIR = ROOT / "public" / "fonts"
SRC = ROOT / "src" / "i18n" / "strings.ts"
OUT = ROOT / "reports" / "font-coverage.json"

ARABIC_RE = re.compile(r"[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]")


def arabic_chars(text: str) -> set[str]:
    return set(ARABIC_RE.findall(text))


def cmap_chars(woff2: Path) -> set[int]:
    from fontTools.ttLib import TTFont

    font = TTFont(str(woff2), lazy=True)
    chars: set[int] = set()
    for table in font["cmap"].tables:
        chars.update(table.cmap.keys())
    name = ""
    try:
        name = font["name"].getDebugName(1) or ""
    except Exception:
        pass
    return chars, name


def main() -> int:
    try:
        from fontTools.ttLib import TTFont  # noqa: F401
    except ImportError:
        print("fontTools not installed. Run: pip install --target /tmp/pylibs fonttools brotli")
        return 2

    source = SRC.read_text(encoding="utf-8")
    used = arabic_chars(source)
    used_cp = {ord(c) for c in used}

    result = {"usedArabicCharCount": len(used), "usedArabicChars": sorted(used), "fonts": {}}
    ok = True

    for role, prefix in [("fallback", "arabic-fallback-400"), ("detail", "arabic-detail-400")]:
        path = FONT_DIR / f"{prefix}.woff2"
        cmap, family = cmap_chars(path)
        used_covered = sorted(c for c in used_cp if c in cmap)
        used_missing = sorted(c for c in used_cp if c not in cmap)
        extra = sorted(c for c in cmap if 0x0600 <= c <= 0x06FF or 0x0750 <= c <= 0x077F or 0xFB50 <= c <= 0xFDFF or 0xFE70 <= c <= 0xFEFF)
        unused_on_page = [c for c in extra if c not in used_cp]
        entry = {
            "file": path.name,
            "family": family,
            "cmapSize": len(cmap),
            "arabicRangeGlyphs": len(extra),
            "usedCharsCovered": len(used_covered),
            "usedCharsMissing": len(used_missing),
            "missingCodepoints": [f"U+{c:04X}" for c in used_missing],
            "unusedArabicCharsInFontCount": len(unused_on_page),
            "unusedArabicSamples": [f"U+{c:04X} {chr(c)}" for c in unused_on_page[:24]],
            "bytes": path.stat().st_size,
        }
        result["fonts"][role] = entry
        if role == "fallback" and used_missing:
            ok = False
        if role == "detail" and len(unused_on_page) == 0:
            ok = False

    result["pass"] = ok
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"页面使用阿拉伯字符 {len(used)} 个")
    for role, e in result["fonts"].items():
        print(
            f"[{role}] {e['family']} {e['file']} cmap={e['cmapSize']} "
            f"覆盖页内 {e['usedCharsCovered']}/{len(used)} "
            f"缺失={e['usedCharsMissing']} 字体含页外阿语字符={e['unusedArabicCharsInFontCount']}"
        )
    print("PASS" if ok else "FAIL", "->", OUT)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
