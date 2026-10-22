"""Separate, escaped learner/teacher outputs. No external links or attachments."""
import base64
import html
import io
import json
import zipfile
import struct
from xml.sax.saxutils import escape


def parts(document):
    teacher = document['kind'] == 'education-teacher'
    content = document['content']
    if set(content) != ({'learner', 'key'} if teacher else {'learner'}):
        raise ValueError('education_audience')
    learner = content['learner']
    result = [('Teacher key' if teacher else 'Learner document') + ': ' + learner['title'], learner['goal']]
    for i, task in enumerate(learner['tasks'], 1):
        result += [str(i) + '. ' + task['title'], task['prompt'], *task['choices']]
        result += ['Criterion: ' + r['criterion'] + ' (' + str(r['maxPoints']) + ')' for r in task['rubric']]
        if teacher:
            result += [a['answer'] + '\n' + a['explanation'] for a in content['key']['answers'] if a['taskId'] == task['id']]
    return result


def render_html(document):
    text = parts(document)
    learner = document['content']['learner']
    resources = {r['versionId']: r for r in document['resources']}
    images = ''
    for task in learner['tasks']:
        for image in task['illustrations']:
            resource = resources[image['assetVersionId']]
            images += '<figure><img src="data:image/png;base64,' + resource['bytes'] + '" alt="' + html.escape(image['alt'], quote=True) + '"><figcaption>' + html.escape(image['caption']) + '</figcaption></figure>'
    return '<!doctype html><html lang="' + html.escape(learner['language'], quote=True) + '" dir="' + learner['direction'] + '"><meta charset="utf-8"><title>' + html.escape(text[0]) + '</title><style>@page{size:A4;margin:18mm}body{font:12pt StudioMono,StudioArabic;line-height:1.65;overflow-wrap:anywhere}h1{font-size:19pt}p{white-space:pre-wrap;orphans:3;widows:3}img{max-width:100%;max-height:180mm}figure{break-inside:avoid}</style><body><h1>' + html.escape(text[0]) + '</h1>' + ''.join('<p>' + html.escape(t) + '</p>' for t in text[1:]) + images + '</body></html>'


def docx(document):
    text = parts(document)
    # Relationships are generated only from verified embedded PNG resources.
    ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
    rtl = document['content']['learner']['direction'] == 'rtl'
    body = ''.join('<w:p><w:pPr>' + ('<w:bidi/>' if rtl else '') + '</w:pPr><w:r><w:t xml:space="preserve">' + escape(t) + '</w:t></w:r></w:p>' for t in text)
    files = {}
    rels = ''
    resources = {r['versionId']: r for r in document['resources']}
    index = 0
    for task in document['content']['learner']['tasks']:
        for image in task['illustrations']:
            index += 1
            resource = resources[image['assetVersionId']]
            data = base64.b64decode(resource['bytes'], validate=True)
            if not data.startswith(b'\x89PNG\r\n\x1a\n'):
                raise ValueError('education_image')
            width, height = struct.unpack('>II', data[16:24])
            if not width or not height or width * height > 4000000:
                raise ValueError('education_image_dimensions')
            scale = min(4000000 / width, 3000000 / height)
            cx, cy = round(width * scale), round(height * scale)
            files[f'word/media/image{index}.png'] = data
            rels += f'<Relationship Id="rId{index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image{index}.png"/>'
            body += f'<w:p><w:r><w:drawing><wp:inline><wp:extent cx="{cx}" cy="{cy}"/><wp:docPr id="{index}" name="Image {index}" descr="{html.escape(image["alt"], quote=True)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="{index}" name="Image"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId{index}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
            body += '<w:p><w:r><w:t>' + escape(image['caption']) + '</w:t></w:r></w:p>'
    files.update({
        '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        'word/_rels/document.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels + '</Relationships>',
        'word/document.xml': f'<w:document xmlns:w="{ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>{body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1020" w:bottom="1020" w:left="1020" w:right="1020"/></w:sectPr></w:body></w:document>',
    })
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, value in files.items():
            archive.writestr(name, value)
    return output.getvalue()
