"""EPUB 3.3 from a bounded immutable VEGA book AST; no network or user HTML."""
import base64, io, re, zipfile
from xml.sax.saxutils import escape

def ordered(nodes):
    children={}
    for n in nodes: children.setdefault(n['parentId'],[]).append(n)
    result=[]
    def visit(parent):
        for n in sorted(children.get(parent,[]),key=lambda x:(x['position'],x['id'])):
            result.append(n);visit(n['id'])
    visit(None)
    if len(result)!=len(nodes): raise ValueError('book_tree')
    return result

def x(value): return escape(str(value),{'"':'&quot;',"'":'&apos;'})

def view(document):
    nodes=ordered(document['nodes']);root=next(n for n in nodes if n['kind']=='root');style=root['data']['style']
    lang=style['language']
    if not re.fullmatch(r'[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*',lang):raise ValueError('book_language')
    resources=document.get('resources',[])
    if len(resources)>100:raise ValueError('book_resources')
    resources={r['versionId']:r for r in resources}
    return nodes,root,style,resources

def content(document):
    nodes,root,style,resources=view(document);body='';notes={n['id']:n for n in nodes if n['data'].get('type')=='footnote'}
    note_numbers={key:i+1 for i,key in enumerate(notes)};backlinks={key:[] for key in notes}
    for n in nodes:
        typ=n['data'].get('type');anchor='n-'+n['id'];text=x(n.get('text',''));title=x(n['data'].get('title',n.get('text','')))
        if n['kind']=='root' or typ in ('outline','footnote','comment'):continue
        if typ in ('series','volume','part','chapter'):
            level='h1' if typ in ('chapter','volume') else 'h2'
            body+=f'<{level} id="{anchor}">{title}</{level}>'
        elif typ=='table':
            rows=n['data']['rows'];body+=f'<table id="{anchor}"><caption>{text or "Table"}</caption>'
            for i,row in enumerate(rows):
                if i==0:body+='<thead>'
                if i==1:body+='<tbody>'
                tag='th' if i==0 else 'td';body+='<tr>'+''.join(f'<{tag}'+(' scope="col"' if i==0 else '')+'>'+x(c)+f'</{tag}>' for c in row)+'</tr>'
                if i==0:body+='</thead>'
            if len(rows)==1:body+='<tbody>'
            body+='</tbody></table>'
        elif typ=='illustration':
            r=resources.get(n['data']['assetVersionId'])
            if not r:raise ValueError('book_resource_missing')
            body+=f'<figure id="{anchor}"><img src="images/{x(r["versionId"])}.png" alt="{x(n["data"]["alt"])}"/><figcaption>{text}</figcaption></figure>'
        else:
            body+=f'<p dir="auto" id="{anchor}">{text}'
            for key in n['data'].get('noteIds',[]):
                if key not in notes:raise ValueError('book_note_missing')
                ref=f'ref-{key}-{len(backlinks[key])}';backlinks[key].append(ref)
                body+=f' <a id="{ref}" href="#n-{key}" epub:type="noteref" role="doc-noteref">{note_numbers[key]}</a>'
            body+='</p>'
    if notes:
        body+='<section epub:type="footnotes" role="doc-endnotes"><h2>Notes</h2>'
        for key,n in notes.items():
            body+=f'<aside id="n-{key}" epub:type="footnote" role="doc-footnote"><p>{note_numbers[key]}. {x(n.get("text",""))} '+''.join(f'<a href="#{ref}" role="doc-backlink">Return to text</a>' for ref in backlinks[key])+'</p></aside>'
        body+='</section>'
    return body

def epub(document):
    nodes,root,style,resources=view(document);lang=x(style['language']);title=x(root['data'].get('title','Book'));direction='rtl' if style['language'].split('-')[0] in ('ar','he','fa','ur') else 'ltr'
    def html(title,body):return f'<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="{lang}" lang="{lang}" dir="{direction}"><head><title>{title}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>{body}</body></html>'
    nav='<nav epub:type="toc" id="toc" role="doc-toc"><h1>Contents</h1><ol>'+''.join(f'<li><a href="book.xhtml#n-{n["id"]}">{x(n["data"].get("title",n.get("text","Chapter")))}</a></li>' for n in nodes if n['data'].get('type')=='chapter')+'</ol></nav>'
    if not any(n['data'].get('type')=='chapter' for n in nodes):raise ValueError('book_chapter_required')
    files={'META-INF/container.xml':'<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      'EPUB/nav.xhtml':html('Contents',nav),'EPUB/book.xhtml':html(title,f'<h1>{title}</h1>'+content(document)),
      'EPUB/style.css':'body { line-height: 1.6; margin: 5%; } p { orphans: 2; widows: 2; } table { border-collapse: collapse; width: 100%; } td,th { border: 1px solid #777; padding: .4em; } img { max-width: 100%; height: auto; } h1,h2 { break-after: avoid; }'}
    manifest='<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="book" href="book.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/>'
    cover=None
    for i,(key,r) in enumerate(resources.items()):
        if not re.fullmatch('[a-fA-F0-9-]{36}',key) or r['mime']!='image/png':raise ValueError('book_resource_type')
        data=base64.b64decode(r['bytes'],validate=True)
        if not data.startswith(b'\x89PNG\r\n\x1a\n') or len(data)>4000000:raise ValueError('book_image')
        files[f'EPUB/images/{key}.png']=data
        iscover=any(n['data'].get('assetVersionId')==key and n['data'].get('role')=='cover' for n in nodes)
        manifest+=f'<item id="img{i}" href="images/{key}.png" media-type="image/png"'+(' properties="cover-image"' if iscover and cover is None else '')+'/>'
        if iscover and cover is None:cover=key
    if cover:
        files['EPUB/cover.xhtml']=html('Cover',f'<section epub:type="cover"><h1>{title}</h1><img src="images/{cover}.png" alt="{title} cover"/></section>')
        manifest+='<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>'
    files['EPUB/package.opf']=f'<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="{lang}"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="pub-id">urn:uuid:{x(document["revisionId"])}</dc:identifier><dc:title>{title}</dc:title><dc:language>{lang}</dc:language><meta property="dcterms:modified">2026-10-22T00:00:00Z</meta><meta property="schema:accessMode">textual</meta><meta property="schema:accessibilityFeature">structuralNavigation</meta><meta property="schema:accessibilityFeature">tableOfContents</meta><meta property="schema:accessibilitySummary">Navigation and note backlinks provided. Human accessibility review required.</meta></metadata><manifest>{manifest}</manifest><spine page-progression-direction="{direction}">'+('<itemref idref="cover"/>' if cover else '')+'<itemref idref="book"/></spine></package>'
    output=io.BytesIO()
    with zipfile.ZipFile(output,'w') as z:
        z.writestr('mimetype',b'application/epub+zip',compress_type=zipfile.ZIP_STORED)
        for name,data in files.items():z.writestr(name,data.encode('utf-8') if isinstance(data,str) else data,compress_type=zipfile.ZIP_DEFLATED)
    return output.getvalue()

def html(document):
    nodes,root,style,resources=view(document)
    body=content(document)
    for key,r in resources.items():body=body.replace('images/'+key+'.png','data:image/png;base64,'+r['bytes'])
    title=x(root['data'].get('title','Book'));rtl=style['language'].split('-')[0] in ('ar','he','fa','ur')
    toc='<nav><h1>Contents</h1><ol>'+''.join(f'<li><a href="#n-{n["id"]}">{x(n["data"].get("title","Chapter"))}</a></li>' for n in nodes if n['data'].get('type')=='chapter')+'</ol></nav>'
    return f'<!doctype html><html lang="{x(style["language"])}" dir="{"rtl" if rtl else "ltr"}"><head><meta charset="utf-8"/><title>{title}</title><style>@page {{size:A4;margin:22mm 20mm;}} body {{font-family:BookArabic,BookMono,sans-serif;font-size:{style["fontSize"]}pt;line-height:1.55;}} p {{orphans:2;widows:2;white-space:pre-wrap;overflow-wrap:anywhere;}} h1,h2 {{break-after:avoid;}} h1[id] {{break-before:auto;}} table {{border-collapse:collapse;width:100%;table-layout:fixed;}} th,td {{border:1px solid #777;padding:6pt;overflow-wrap:anywhere;}} thead {{display:table-header-group;}} img {{max-width:100%;max-height:200mm;}} figure {{break-inside:avoid;}} nav {{break-after:page;}}</style></head><body><h1>{title}</h1><p>Revision {x(document["revisionId"])}</p>{toc}{body}</body></html>'

def docx(document):
    nodes,root,style,resources=view(document);rtl=style['language'].split('-')[0] in ('ar','he','fa','ur');ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
    notes=[n for n in nodes if n['data'].get('type')=='footnote'];noteids={n['id']:i+1 for i,n in enumerate(notes)}
    def run(text):return '<w:r><w:rPr>'+('<w:rtl/>' if rtl else '')+'</w:rPr><w:t xml:space="preserve">'+x(text)+'</w:t></w:r>'
    def p(text,typ='Normal',extra='',runs=''):
        return '<w:p><w:pPr><w:pStyle w:val="'+typ+'"/>'+('<w:bidi/>' if rtl or re.search('[\u0600-\u06ff]',str(text)) else '')+extra+'</w:pPr>'+run(text)+runs+'</w:p>'
    title=root['data'].get('title','Book');body=p(title,'Title')+p('Revision '+document['revisionId'])+p('Contents','Heading1')
    body+='<w:p><w:fldSimple w:instr="TOC \\o &quot;1-2&quot; \\h \\z \\u"><w:r><w:t>Update this field in Word for page numbers</w:t></w:r></w:fldSimple></w:p>'
    for n in nodes:
        if n['data'].get('type')=='chapter':body+=p(n['data'].get('title','Chapter'))
    image_rels=[];image_files={};drawingid=1
    for n in nodes:
        typ=n['data'].get('type')
        if n['kind']=='root' or typ in ('outline','footnote','comment'):continue
        if typ in ('chapter','volume','part','series'):
            body+=p(n['data'].get('title',n.get('text','')),'Heading1' if typ in ('chapter','volume') else 'Heading2','<w:pageBreakBefore/>' if typ=='chapter' else '')
        elif typ=='table':
            rows=n['data']['rows'];width=9000//len(rows[0]);body+=p(n.get('text',''))+'<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>'+''.join(f'<w:{s} w:val="single" w:sz="4" w:color="777777"/>' for s in ('top','left','bottom','right','insideH','insideV'))+'</w:tblBorders></w:tblPr><w:tblGrid>'+''.join(f'<w:gridCol w:w="{width}"/>' for c in rows[0])+'</w:tblGrid>'
            for i,row in enumerate(rows):body+='<w:tr>'+('<w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>' if i==0 else '<w:trPr><w:cantSplit/></w:trPr>')+''.join(f'<w:tc><w:tcPr><w:tcW w:w="{width}" w:type="dxa"/></w:tcPr>'+p(c)+'</w:tc>' for c in row)+'</w:tr>'
            body+='</w:tbl>'+p('')
        elif typ=='illustration':
            key=n['data']['assetVersionId'];r=resources.get(key)
            if not r:raise ValueError('book_resource_missing')
            rel='image'+str(drawingid);image_rels.append(f'<Relationship Id="{rel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/{key}.png"/>');image_files[f'word/media/{key}.png']=base64.b64decode(r['bytes'],validate=True)
            body+='<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="1828800" cy="1828800"/><wp:docPr id="'+str(drawingid)+'" name="Illustration" descr="'+x(n['data']['alt'])+'"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="Image"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="'+rel+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="1828800"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'+p(n.get('text',''));drawingid+=1
        else:
            refs=''.join(f'<w:r><w:footnoteReference w:id="{noteids[key]}"/></w:r>' for key in n['data'].get('noteIds',[]))
            body+=p(n.get('text',''),runs=refs)
    body+='<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1247" w:right="1134" w:bottom="1247" w:left="1134"/></w:sectPr>'
    fonts={'DroidSansMono':'Droid Sans Mono','NotoNaskhArabic':'Noto Naskh Arabic'}[style['font']];size=round(style['fontSize']*2)
    defaults=f'<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="{fonts}" w:hAnsi="{fonts}" w:cs="Noto Naskh Arabic"/><w:sz w:val="{size}"/><w:szCs w:val="{size}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="340" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    styles=defaults+''.join(f'<w:style w:type="paragraph" w:styleId="{name}"><w:name w:val="{name}"/><w:pPr><w:keepNext/><w:keepLines/></w:pPr><w:rPr><w:b/><w:color w:val="000000"/><w:sz w:val="{sz}"/></w:rPr></w:style>' for name,sz in [('Title',36),('Heading1',30),('Heading2',26)])
    files={'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/></Types>',
     '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="doc" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
     'word/document.xml':f'<w:document xmlns:w="{ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>{body}</w:body></w:document>',
     'word/styles.xml':f'<w:styles xmlns:w="{ns}">{styles}</w:styles>',
     'word/footnotes.xml':f'<w:footnotes xmlns:w="{ns}"><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>'+''.join(f'<w:footnote w:id="{noteids[n["id"]]}">'+p('',runs='<w:r><w:footnoteRef/></w:r>'+run(' '+n.get('text','')))+'</w:footnote>' for n in notes)+'</w:footnotes>',
     'word/_rels/document.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="notes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>'+''.join(image_rels)+'</Relationships>'}
    files.update(image_files);out=io.BytesIO()
    with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
        for name,data in files.items():z.writestr(name,('<?xml version="1.0" encoding="UTF-8"?>'+data).encode('utf-8') if isinstance(data,str) else data)
    return out.getvalue()
