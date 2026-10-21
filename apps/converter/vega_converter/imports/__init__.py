"""Bounded converters. Source spans use UTF-16 code units for the web contract."""
import hashlib
import uuid


def offset(text):
    return len(text.encode('utf-16-le')) // 2


def block(kind, text, start, end, *, parent=None, page=None, bbox=None, confidence=1.0, extensions=None):
    return dict(id=str(uuid.uuid4()), parentId=parent, type=kind, text=text,
                source=dict(start=start, end=end, page=page, bbox=bbox), confidence=confidence,
                extensions=extensions or {})


def result(version, source, blocks, unsupported=None, issues=None):
    if not blocks or len(blocks) > 9999 or len(source) > 1000000:
        raise ValueError('import_limit_or_empty')
    problems = list(issues or [])
    for b in blocks:
        if b['confidence'] < .85:
            problems.append(dict(id='review-' + b['id'], blockId=b['id'], code='LOW_CONFIDENCE', required=True))
    return dict(parserVersion=version, sourceText=source,
                extractedTextHash=hashlib.sha256(source.encode('utf-8')).hexdigest(), blocks=blocks,
                issues=problems, unsupported=sorted(set(unsupported or [])))


def parse(format_name, data, encoding):
    if len(data) > 16 * 1024 * 1024:
        raise ValueError('import_size')
    if format_name == 'fountain':
        from .fountain import parse as fountain
        return fountain(data.decode('utf-8-sig', errors='strict'))
    if format_name == 'fdx':
        from .fdx import parse as fdx
        return fdx(data)
    if format_name == 'docx':
        from .docx import parse as docx
        return docx(data)
    if format_name in ('txt', 'paste'):
        from .text import parse as text
        return text(data,encoding,format_name=='paste')
    if format_name == 'rtf':
        from .text import rtf
        return rtf(data,encoding)
    if format_name == 'pdf':
        from .pdf import parse as pdf
        try: return pdf(data)
        except ValueError as error:
            if str(error)!='OCR_REQUIRED': raise
            from .ocr import parse as ocr
            return ocr(data)
    if format_name == 'ocr':
        from .pdf import reader, parse as pdf
        if all(page.extract_text().strip() for page in reader(data).pages): return pdf(data)
        from .ocr import parse as ocr
        return ocr(data)
    raise ValueError('unsupported_format')
