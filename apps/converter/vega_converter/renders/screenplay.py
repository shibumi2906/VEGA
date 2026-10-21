import io, zipfile
from xml.sax.saxutils import escape

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

def docx(document):
    pages = document['pages']
    if not 1 <= len(pages) <= 1000:
        raise ValueError('render_pages')
    def paragraph(text, indent=0, page_break=False, center=False):
        if not isinstance(text, str) or len(text) > 10000:
            raise ValueError('render_text')
        # XML 1.0 controls are rejected, never silently stripped.
        if any(ord(c) < 32 and c not in '\t\n\r' for c in text):
            raise ValueError('render_control')
        prop = '<w:spacing w:after="0" w:line="240" w:lineRule="exact"/>'
        prop += f'<w:ind w:left="{int(indent)*120}"/>'
        if page_break: prop += '<w:pageBreakBefore/>'
        if center: prop += '<w:jc w:val="center"/>'
        runs = ''.join('<w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="24"/></w:rPr><w:t xml:space="preserve">'+escape(line)+'</w:t></w:r>'+('<w:r><w:br/></w:r>' if i < len(text.split('\n'))-1 else '') for i,line in enumerate(text.split('\n')))
        return '<w:p><w:pPr>'+prop+'</w:pPr>'+runs+'</w:p>'
    profile = document['profile']
    body = paragraph(profile['title'], center=True)+paragraph(profile['author'], center=True)
    if profile.get('production'):
        production=profile['production']
        body += paragraph(production['label']+' / '+production['date']+' / '+production['color'],center=True)
    for page in pages:
        body += paragraph(page['label']+'.', page_break=True)
        for line in page['lines']:
            if line['type'] == 'page_break': continue
            body += paragraph(line['text'], line['indent'])
    body += '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'
    files = {
        '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        'word/document.xml': f'<w:document xmlns:w="{W}"><w:body>{body}</w:body></w:document>',
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, xml in files.items():
            info = zipfile.ZipInfo(name, (2000,1,1,0,0,0))
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+xml)
    return out.getvalue()
