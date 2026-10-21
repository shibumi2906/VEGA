import re
from . import block, offset, result
ENCODINGS = {'utf-8':'utf-8-sig','utf-16le':'utf-16','windows-1251':'cp1251','windows-1252':'cp1252'}


def classify(text):
    if re.match(r'(?i)^(INT|EXT|EST|I/E)[. ]',text): return 'scene_heading', .95
    if text.startswith('(') and text.endswith(')'): return 'parenthetical', .8
    if text.isupper() and text.endswith('TO:'): return 'transition', .95
    if text.isupper() and any(c.isalpha() for c in text): return 'character', .7
    return 'action', .7


def normalized(source, version, unsupported=None):
    source=source.replace('\r\n','\n').replace('\r','\n')
    if any(ord(c)<32 and c not in '\n\t' for c in source): raise ValueError('text_controls')
    blocks=[]
    for line in re.finditer(r'[^\n]+',source):
        if not line.group().strip(): continue
        kind,confidence=classify(line.group().strip())
        blocks.append(block(kind,line.group(),offset(source[:line.start()]),offset(source[:line.end()]),confidence=confidence))
    return result(version,source,blocks,unsupported)


def parse(data,encoding,paste=False):
    if encoding not in ENCODINGS: raise ValueError('text_encoding')
    codec=ENCODINGS[encoding]
    if encoding=='utf-16le': codec='utf-16-le'
    return normalized(data.decode(codec,errors='strict').lstrip('\ufeff'),'vega-paste-v1' if paste else 'vega-txt-v1')


def rtf(data,encoding):
    from striprtf.striprtf import rtf_to_text
    if encoding not in ENCODINGS: raise ValueError('rtf_encoding')
    raw=data.decode(ENCODINGS[encoding],errors='strict')
    if not raw.startswith('{\\rtf') or re.search(r'\\bin\d+',raw): raise ValueError('rtf_header_or_binary')
    depth=0
    for token in re.findall(r"\\(?:[A-Za-z]+-?\d* ?|'[0-9A-Fa-f]{2}|[{}\\])|[{}]",raw):
        if token=='{': depth+=1
        elif token=='}': depth-=1
        if depth<0 or depth>64: raise ValueError('rtf_structure')
    if depth: raise ValueError('rtf_structure')
    unsupported=['rtf-formatting-flattened']
    for destination in sorted(set(re.findall(r'\\(header\w*|footer\w*|pict|object|field|footnote|annotation)\b',raw))):
        unsupported.append('rtf-destination-may-be-excluded:'+destination)
    text=rtf_to_text(raw,encoding=ENCODINGS[encoding],errors='strict')
    text=text.encode('utf-16-le',errors='surrogatepass').decode('utf-16-le',errors='strict')
    return normalized(text,'vega-rtf-striprtf-0.0.29-v1',unsupported)
