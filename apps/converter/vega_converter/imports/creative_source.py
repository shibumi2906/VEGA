"""Text-only source preview for creative briefs; never fetch external links."""
from . import parse


def extract(format_name, data, encoding):
    if not data or len(data) > 16 * 1024 * 1024:
        raise ValueError('SOURCE_SIZE_LIMIT')
    if format_name not in ('txt', 'md', 'docx', 'pdf'):
        raise ValueError('SOURCE_FORMAT_INVALID')
    ocr = False
    if format_name == 'pdf':
        from .pdf import reader, parse as pdf
        document = reader(data)
        if len(document.pages) > 30:
            raise ValueError('SOURCE_PAGE_LIMIT')
        try:
            result = pdf(data)
        except ValueError as error:
            if str(error) != 'OCR_REQUIRED':
                raise
            from .ocr import parse as recognize
            result = recognize(data, max_pages=30, per_page_timeout=60, raster_size=1800)
            ocr = True
    else:
        result = parse('txt' if format_name == 'md' else format_name, data, encoding)
    text = result['sourceText']
    if not text.strip():
        raise ValueError('SOURCE_TEXT_EMPTY')
    if len(text.encode('utf-16-le')) // 2 > 200000:
        raise ValueError('SOURCE_TEXT_LIMIT')
    return {'text': text, 'ocr': ocr, 'warnings': result['unsupported']}
