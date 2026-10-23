"""Independent structural PDF inspection. This is NOT an ISO PDF/X validator."""
import hashlib
import io
from pypdf import PdfReader


def inspect_pdf(data, profile):
    if not data or len(data) > 16 * 1024 * 1024:
        raise ValueError('RELEASE_PDF_SIZE')
    issues = []

    def issue(code, location, expected, actual, fix):
        issues.append(dict(code=code, severity='blocker', location=location,
                           expected=expected, actual=actual, fix=fix))

    reader = PdfReader(io.BytesIO(data), strict=True)
    if reader.is_encrypted:
        raise ValueError('RELEASE_PDF_ENCRYPTED')
    if not 0 < len(reader.pages) <= 1000:
        raise ValueError('RELEASE_PDF_PAGE_LIMIT')
    root = reader.trailer['/Root']
    if any(k in root for k in ['/OpenAction', '/AA', '/AcroForm']) or root.get('/Names'):
        issue('PDF_ACTIVE_CONTENT', 'catalog', 'Статический PDF', 'Активное содержимое', 'Экспортировать статический PDF')
    visited = set()

    def resources(r, location, depth=0):
        if depth > 16:
            raise ValueError('RELEASE_PDF_RESOURCE_DEPTH')
        r = r.get_object()
        for name, ref in r.get('/Font', {}).get_object().items() if r.get('/Font') else []:
            font = ref.get_object()
            fonts = [f.get_object() for f in font.get('/DescendantFonts', [])] or [font]
            for f in fonts:
                desc = f.get('/FontDescriptor')
                desc = desc.get_object() if desc else {}
                if f.get('/Subtype') != '/Type3' and not any(k in desc for k in ['/FontFile', '/FontFile2', '/FontFile3']):
                    issue('FONT_NOT_EMBEDDED', location + '.font.' + str(name), 'Вложенный шрифт', str(f.get('/BaseFont', 'unknown')), 'Включить вложение разрешённых шрифтов')
        for name, ref in r.get('/XObject', {}).get_object().items() if r.get('/XObject') else []:
            obj = ref.get_object()
            key = (getattr(ref, 'idnum', id(obj)), getattr(ref, 'generation', 0))
            if key in visited:
                continue
            visited.add(key)
            if obj.get('/Subtype') == '/Form' and obj.get('/Resources'):
                resources(obj['/Resources'], location + '.form.' + str(name), depth + 1)

    for index, page in enumerate(reader.pages):
        location = 'page.' + str(index + 1)
        width, height = float(page.mediabox.width) * 25.4 / 72, float(page.mediabox.height) * 25.4 / 72
        size = profile['size']
        if any(abs(a - b) > 0.2 for a, b in [(width, size['widthMm'] or 0), (height, size['heightMm'] or 0)]):
            issue('PDF_SIZE_MISMATCH', location, str([size['widthMm'], size['heightMm']]), str([width, height]), 'Согласовать размер страницы и профиль')
        if page.get('/AA') or page.get('/Annots'):
            # Conservative release policy: links/annotations require flattening too.
            issue('PDF_ANNOTATIONS', location, 'Без интерактивных аннотаций', 'Аннотации присутствуют', 'Экспортировать статическую страницу')
        if page.get('/Resources'):
            resources(page['/Resources'], location)
        if profile['kind'] == 'print':
            if '/TrimBox' not in page or '/BleedBox' not in page:
                issue('PDF_PRINT_BOXES', location, 'Явные TrimBox и BleedBox', 'Не заданы', 'Настроить обрезной формат и вылеты')
    return dict(artifactHash=hashlib.sha256(data).hexdigest(), inspector='vega-pypdf-structural-1',
                pages=len(reader.pages), issues=issues, conformance='structural-only')
