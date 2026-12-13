"""Compare actual PDFs against WebView2 pages. Pass --photo after build.ps1 -PhotoTest."""
import json
import re
import sys
import unicodedata
from pathlib import Path
import pdfplumber

root = Path(__file__).resolve().parents[1]
photo = "--photo" in sys.argv
report = "photo-results.json" if photo else "results.json"
results = json.loads((root / "tmp" / report).read_text(encoding="utf-8-sig"))
assert not results.get("failure"), results.get("failure")
assert len(results["documents"]) >= (1 if photo else 3)

def normalize(text):
    # A soft hyphen can disappear or become a visible hyphen at a line break.
    return re.sub(r"[\s·\u00ad\u2010]+", "", unicodedata.normalize("NFKC",text))

for item in results["documents"]:
    file = root / "tmp/pdfs" / item["file"]
    with pdfplumber.open(file) as doc:
        assert len(doc.pages) == item["count"] == len(item["expected"]), file
        for i, page in enumerate(doc.pages):
            assert abs(page.width - 595.28) < 1 and abs(page.height - 841.89) < 1, file
            visible = normalize(page.extract_text() or "")
            expected = normalize(item["expected"][i])
            assert visible == expected and visible, f"PDF text mismatch on page {i+1} of {file}"
            header = item["headers"][i]
            bars = [r for r in page.rects if r["top"] < 16 and r["height"] < 22
                    and r["fill"] and max(r["non_stroking_color"]) < .2]
            assert len(bars) == int(bool(header)), f"Header background on page {i+1}"
            if header:
                bar = bars[0]
                assert abs(bar["x0"] - 8*72/25.4) < 1 and 0 < bar["top"] < bar["bottom"] < 36
                ink = [g for g in page.chars if g["top"] < bar["bottom"]]
                assert normalize("".join(g["text"] for g in ink)) == normalize(header)
                assert all(min(g["non_stroking_color"]) > .95 and bar["x0"] < g["x0"]
                           and g["x1"] < bar["x1"] and g["bottom"] <= bar["bottom"] for g in ink)
            for glyph in page.chars:
                assert 0 <= glyph["x0"] < page.width and glyph["x1"] <= page.width + 1
                assert 0 <= glyph["top"] < page.height and glyph["bottom"] <= page.height + 1
            if photo:
                expected_images = item["media"][i]
                assert len(expected_images)==len(page.images), f"Image count, page {i+1}"
                for image, (_, w, h, css_w, css_h) in zip(page.images,expected_images):
                    assert abs(image["width"]/image["height"] - w/h)<.01
                    assert abs(image["width"] - float(css_w[:-2])*.75)<1
                    assert abs(image["height"] - float(css_h[:-2])*.75)<1
                    assert abs((image["x0"]+image["x1"]-page.width)/2)<1
                    assert min(image["x0"],image["top"],page.width-image["x1"],page.height-image["bottom"])>=71
            for image in page.images:
                assert 0 <= image["x0"] and image["x1"] <= page.width + 1
                assert 0 <= image["top"] and image["bottom"] <= page.height + 1
        first = doc.pages[0]
        if photo:
            assert len(first.images)==1 and sum(len(page.images) for page in doc.pages)==10
            assert item["media"][0][0][0]=="hero"
            print("PASS  1 cover and 9 illustrations. Positions, page margins, dimensions and aspect ratios verified.")
        if file.name == "ReadCraft-sample.pdf":
            assert len(first.images) == 1 and abs(first.images[0]["x0"]-72) < 1
            assert any("TimesNewRoman" in g["fontname"] and abs(g["size"]-14) < .15 for g in first.chars)
            assert any("Bold" in g["fontname"] and abs(g["size"]-20) < .15 for g in first.chars)
        if file.name == "ReadCraft-custom.pdf":
            assert all(not page.images for page in doc.pages)
        print(f"PASS  {file.name} | {len(doc.pages)} searchable A4 pages")
