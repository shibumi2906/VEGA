"""Check real files written by the stages 190–193 integration scenario."""
import hashlib
import io
import json
import struct
import sys
from pathlib import Path
from zipfile import ZipFile

from pypdf import PdfReader


def read(root, name, expected):
    with ZipFile(root / (name + ".zip")) as archive:
        assert archive.testzip() is None
        assert archive.namelist() == [*expected, "report.json"], archive.namelist()
        report = json.loads(archive.read("report.json"))
        assert report["printQualified"] is False
        files = {key: archive.read(key) for key in expected}
        assert report["files"] == [
            {"name": key, "sha256": hashlib.sha256(value).hexdigest()}
            for key, value in files.items()
        ]
        return files, report


def pages(data, count, trim_width=148, trim_height=210):
    result = PdfReader(io.BytesIO(data), strict=True).pages
    assert len(result) == count
    for page in result:
        for box, width, height in (
            (page.trimbox, trim_width, trim_height),
            (page.bleedbox, trim_width + 6, trim_height + 6),
        ):
            assert abs(float(box.width) * 25.4 / 72 - width) < 0.01
            assert abs(float(box.height) * 25.4 / 72 - height) < 0.01
    return result


def png(data, width, height):
    assert data.startswith(b"\x89PNG\r\n\x1a\n")
    assert struct.unpack(">II", data[16:24]) == (width, height)
    chunks = {}
    cursor = 8
    while cursor < len(data):
        length, kind = struct.unpack(">I4s", data[cursor:cursor + 8])
        chunks[kind] = data[cursor + 8:cursor + 8 + length]
        cursor += length + 12
    return chunks


def check(root):
    original, first = read(root, "book-original", ["interior.pdf", "cover.pdf"])
    updated, second = read(root, "book-updated", ["interior.pdf", "cover.pdf"])
    assert original["interior.pdf"] != updated["interior.pdf"]
    assert first["revisions"][0]["sourceId"] != second["revisions"][0]["sourceId"]
    assert first["revisions"][1]["sourceId"] == second["revisions"][1]["sourceId"]
    book_pages = pages(original["interior.pdf"], 8)
    assert "A keeper chooses a path." in book_pages[0].extract_text()
    assert book_pages[0]["/Resources"]["/Font"]
    pages(original["cover.pdf"], 1, 300)
    a4, _ = read(root, "book-a4", ["interior.pdf", "cover.pdf"])
    pages(a4["interior.pdf"], 8, 210, 297)
    pages(a4["cover.pdf"], 1, 424, 297)

    for mode, count in (("one", 6), ("two", 3)):
        files, report = read(root, "coloring-" + mode, ["coloring.pdf"])
        assert report["checks"][-1]["blankBacks"] == (mode == "one")
        result = pages(files["coloring.pdf"], count)
        assert [page.get_contents() is not None and bool(page.get_contents().get_data()) for page in result] == (
            [True, False] * 3 if mode == "one" else [True] * 3
        )

    files, printed = read(root, "comic-print", ["comic.pdf"])
    for i, page in enumerate(pages(files["comic.pdf"], 3), start=1):
        assert "Scene " + str(i) in page.extract_text()
    files, digital = read(root, "comic-digital", [f"page-{i:03}.png" for i in range(1, 4)])
    assert printed["checks"][-1]["pageOrder"] == digital["checks"][-1]["pageOrder"]
    for data in files.values():
        png(data, 640, 800)

    files, _ = read(root, "image-digital", ["image.png"])
    png(files["image.png"], 640, 800)
    files, _ = read(root, "image-jpeg", ["image.jpg"])
    assert files["image.jpg"].startswith(b"\xff\xd8")
    files, _ = read(root, "image-print", ["image.png"])
    chunks = png(files["image.png"], 1182, 1477)
    assert chunks[b"sRGB"] == b"\x00"
    assert struct.unpack(">IIB", chunks[b"pHYs"]) == (11811, 11811, 1)


if __name__ == "__main__":
    check(Path(sys.argv[1]))
    print("PASS: ZIP hashes, PDF page geometry and order, PNG dimensions and print metadata")
