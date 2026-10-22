import io, zipfile
from xml.sax.saxutils import escape

def docx(view):
    d=view['document']; timing=view['timing']
    def p(text,keep=False):
        props='<w:pPr><w:keepNext/><w:keepLines/></w:pPr>' if keep else ''
        return '<w:p>'+props+''.join('<w:r><w:t xml:space="preserve">'+escape(line)+'</w:t></w:r><w:r><w:br/></w:r>' for line in str(text).split('\n'))+'</w:p>'
    def cell(text):
        return '<w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/></w:tcPr>'+p(text)+'</w:tc>'
    body=p(d['title'],True)+p('Revision '+d['revisionId']+' / Source '+d['source']['revisionId'])+p(f"Target {d['targetMs']} ms / Computed {timing['computedMs']} ms")+p(d['productionNotes'])
    for scene in view['scenes']:
        body+=p(scene['title'],True)+p(scene['metadata'],True)
        body+='<w:tbl><w:tblPr><w:tblW w:w="14400" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>'+''.join(f'<w:{side} w:val="single" w:sz="4" w:color="777777"/>' for side in ['top','left','bottom','right','insideH','insideV'])+'</w:tblBorders></w:tblPr><w:tblGrid>'+('<w:gridCol w:w="1800"/>'*8)+'</w:tblGrid>'
        body+='<w:tr><w:trPr><w:tblHeader/></w:trPr>'+''.join(cell(c) for c in view['columns'])+'</w:tr>'
        for row in scene['rows']:
            body+='<w:tr><w:trPr><w:cantSplit/></w:trPr>'+''.join(cell(c) for c in row)+'</w:tr>'
        body+='</w:tbl>'+p('')
    body+=p(f"Computed {timing['computedMs']} ms")+'<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="480" w:right="480" w:bottom="480" w:left="480"/></w:sectPr>'
    ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
    files={'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml':f'<w:document xmlns:w="{ns}"><w:body>{body}</w:body></w:document>',
    'word/_rels/document.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'word/styles.xml':f'<w:styles xmlns:w="{ns}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="16"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="60"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>'}
    out=io.BytesIO()
    with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
        for name,text in files.items():
            info=zipfile.ZipInfo(name,date_time=(2026,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;z.writestr(info,('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+text).encode('utf-8'))
    return out.getvalue()
