"""Assemble and inspect the test print profile. Production color qualification is separate."""
import base64
import io

from pypdf import PdfReader, PdfWriter, Transformation
from pypdf.generic import RectangleObject

from .release import inspect_pdf

PT = 72 / 25.4


def assemble(inputs, width, height, bleed, blank_backs):
    if not 1 <= len(inputs) <= 24 or not 0 <= bleed <= 30 or not 20 <= min(width, height) <= max(width, height) <= 1200:
        raise ValueError("PUBLICATION_PDF_GEOMETRY")
    paper_width = width + 2 * bleed
    paper_height = height + 2 * bleed
    writer = PdfWriter()

    def add_page():
        page = writer.add_blank_page(paper_width * PT, paper_height * PT)
        page.trimbox = RectangleObject([bleed * PT, bleed * PT, (width + bleed) * PT, (height + bleed) * PT])
        page.bleedbox = RectangleObject([0, 0, paper_width * PT, paper_height * PT])
        return page

    for index, entry in enumerate(inputs, start=1):
        data = base64.b64decode(entry["bytes"], validate=True)
        reader = PdfReader(io.BytesIO(data), strict=True)
        offset = 0 if entry["hasBleed"] else bleed
        expected_width = paper_width if entry["hasBleed"] else width
        expected_height = paper_height if entry["hasBleed"] else height
        if reader.is_encrypted or not reader.pages:
            raise ValueError("PUBLICATION_PDF_INPUT_INVALID")
        for page in reader.pages:
            if len(writer.pages) >= 200:
                raise ValueError("PUBLICATION_PAGE_LIMIT")
            if page.rotation or page.get("/Annots") or (
                abs(float(page.mediabox.width) / PT - expected_width) > 0.5
                or abs(float(page.mediabox.height) / PT - expected_height) > 0.5
            ):
                return {"error": f"PUBLICATION_PDF_PAGE_GEOMETRY:input.{index}"}
            add_page().merge_transformed_page(page, Transformation().translate(offset * PT, offset * PT))
            if blank_backs:
                add_page()
    output = io.BytesIO()
    writer.write(output)
    data = output.getvalue()
    inspection = inspect_pdf(data, {"kind": "print", "size": {"widthMm": paper_width, "heightMm": paper_height}})
    if inspection["issues"]:
        issue = inspection["issues"][0]
        return {"error": "PUBLICATION_" + issue["code"] + ":" + issue["location"]}
    return {"bytes": base64.b64encode(data).decode("ascii"), "inspection": inspection}
