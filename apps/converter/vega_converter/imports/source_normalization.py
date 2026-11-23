"""Conservative OCR preview cleanup. Raw OCR is always retained by the caller."""
import re
import unicodedata


def clean_line(text):
    text = unicodedata.normalize('NFC', text).replace('\ufeff', '').replace('\u200b', '')
    text = text.replace('\u00ad', '').replace('\u00a0', ' ')
    text = re.sub(r'[^\S\r\n]+', ' ', text).strip()
    return re.sub(r' +([,.;:!?])', r'\1', text)


def obvious_noise(text, confidence):
    """Filter symbol-only lines and weak tiny fragments, never repair names/words."""
    words = re.findall(r'[^\W\d_]+', text, re.UNICODE)
    letters = sum(len(word) for word in words)
    digits = sum(c.isdigit() for c in text)
    if not letters and not digits:
        return True
    if not words:
        return confidence < .45
    longest = max(map(len, words))
    if longest >= 3:
        return False
    if text.isalpha() and text.istitle() and len(text) >= 2:
        return False
    symbols = sum(not c.isalnum() and not c.isspace() for c in text)
    if symbols > letters + digits and confidence < .85:
        return True
    return letters <= 4 and not digits and confidence < .9


def normalize_ocr(blocks):
    paragraphs = []
    previous_group = None
    removed = joined = uncertain = 0
    previous_soft = False
    for item in blocks:
        raw = item['text']
        text = clean_line(raw)
        ext = item.get('extensions', {})
        confidence = ext.get('wordConfidence', item.get('confidence', 0))
        if not text or obvious_noise(text, confidence):
            removed += 1
            previous_group = None
            continue
        if confidence < .7:
            uncertain += 1
        group = (item['source'].get('page'), *ext.get('ocrParagraph', [item['id']]))
        bullet = bool(re.match(r'^(?:[-*•]|\d+[.)])\s', text))
        if paragraphs and group == previous_group and not bullet:
            if paragraphs[-1].endswith('-'):
                paragraphs[-1] += '\n' + text
            else:
                paragraphs[-1] += ('' if previous_soft else ' ') + text
                joined += 1
        else:
            paragraphs.append(text)
        previous_group = None if bullet else group
        previous_soft = raw.rstrip().endswith('\u00ad')
    # An uncertain recognition must remain inspectable rather than appear as an empty upload.
    fallback = not paragraphs
    text = '\n\n'.join(paragraphs) if paragraphs else '\n'.join(clean_line(b['text']) for b in blocks)
    return text, {'version': 1, 'removedLines': removed, 'joinedLines': joined,
                  'uncertainLines': uncertain, 'rawFallback': fallback}
