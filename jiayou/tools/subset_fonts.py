#!/usr/bin/env python3
"""只保留網站用到的字，把 LINE Seed TW 從每個字重 3 MB 縮到幾十 KB。
用法：python3 -I tools/subset_fonts.py <放 line-seed-tw-chinese-traditional-*-normal.woff2 的資料夾>
網站文字有改，就重新跑一次（字型來源：npm 的 @fontsource/line-seed-tw，SIL OFL 授權）。"""
import sys, pathlib
from fontTools import subset
src = pathlib.Path(sys.argv[1])
here = pathlib.Path(__file__).resolve().parent.parent
text = "".join(f.read_text(encoding="utf-8") for f in here.rglob("*.html"))  # every page of the site
chars = set(text) | set(chr(c) for c in range(0x20, 0x7F)) | set("，。、：；！？「」『』（）～—…・｜％")
for w in (400, 700, 800):
    f = src / f"line-seed-tw-chinese-traditional-{w}-normal.woff2"
    opts = subset.Options(); opts.flavor = "woff2"; opts.layout_features = ["*"]
    font = subset.load_font(str(f), opts)
    sub = subset.Subsetter(opts); sub.populate(text="".join(chars)); sub.subset(font)
    # OFL: a subset is a modified version, so it must not carry the reserved name "LINE Seed TW"
    for rec in font["name"].names:
        if rec.nameID in (1, 3, 4, 6, 16, 17, 21, 22):
            rec.string = {1: "Jiayou Seed", 16: "Jiayou Seed", 21: "Jiayou Seed"}.get(rec.nameID, f"JiayouSeed-{w}")
    out = here / "fonts" / f"lineseed-{w}.woff2"
    subset.save_font(font, str(out), opts)
    print(out.name, out.stat().st_size // 1024, "KB")
