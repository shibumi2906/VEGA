"""Export one small AST to DOCX and EPUB/HTML; run with the bundled Python runtime."""
import base64
import hashlib
import html
import json
from pathlib import Path
import sys
import uuid
import zipfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'.tools/rendering'))
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools import subset
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.opc.part import Part
from docx.opc.packuri import PackURI
from docx.oxml import parse_xml
from docx.opc.oxml import serialize_part_xml

OUT = ROOT/'artifacts/stage-14'
FONT_ROOT = Path('C:/Program Files/Android/Android Studio/plugins/design-tools/resources/layoutlib/data/fonts')


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    story = json.loads((ROOT/'tests/fixtures/story/universe.json').read_text(encoding='utf-8'))
    strings = json.loads((ROOT/'tests/fixtures/languages/strings.json').read_text(encoding='utf-8'))['strings']
    ast = {'title': story['title'], 'chapter': 'Возвращение света',
           'paragraph': 'Соляное море затихло. Лея проверила фонарь и дала лодке сигнал.',
           'dialogue': {'speaker': 'ЛЕЯ', 'text': 'Свет ведёт нас домой.'},
           'shots': [{'number': n+1, 'camera': x['camera']['size'], 'sound': x['sound'][0]['text'], 'seconds': x['duration_ms']/1000} for n,x in enumerate(story['shots'][:2])],
           'samples': [x for x in strings if x['language'] in ['ar','zh','am']]}
    (OUT/'ast.json').write_text(json.dumps(ast, ensure_ascii=False, indent=2),encoding='utf-8')
    required_text = json.dumps(ast,ensure_ascii=False)+' Кадр Камера Звук Секунды Кадры первой сцены'
    fonts = {}
    source_info = []
    for key, filename in [('body','RobotoStatic-Regular.ttf'),('ar','NotoNaskhArabic-Regular.ttf'),('zh','NotoSansCJK-Regular.ttc'),('am','NotoSansEthiopic-VF.ttf')]:
        source = FONT_ROOT/filename
        cached = OUT/f'{key}.ttf' if '--reuse-fonts' in sys.argv and key!='body' and (OUT/f'{key}.ttf').is_file() else None
        font = TTFont(cached or source, fontNumber=0)
        license_text = '\n'.join(n.toUnicode() for n in font['name'].names if n.nameID in [0,13,14])
        source_info.append({'file': filename, 'sha256': hashlib.sha256(source.read_bytes()).hexdigest(), 'license_metadata': license_text})
        if 'fvar' in font:
            font = instantiateVariableFont(font,{axis.axisTag: axis.defaultValue for axis in font['fvar'].axes},inplace=True)
        text = required_text if key=='body' else next(x['mixed_text'] for x in ast['samples'] if x['language']==key)
        cmap = font.getBestCmap()
        if key!='body':
            missing = [c for c in text if not c.isspace() and ord(c) not in cmap and ord(c) not in fonts['body']['cmap']]
            if missing: raise ValueError(f'Missing glyphs {key}: {missing}')
        opts = subset.Options(); opts.name_IDs=['*']; opts.name_legacy=True
        sub = subset.Subsetter(options=opts); sub.populate(text=text); sub.subset(font)
        # The installed Word 2007 cannot safely use embedded CFF/CFF2. Convert only
        # the small subset to quadratic TrueType outlines; preserve source license.
        if 'CFF ' in font or 'CFF2' in font:
            glyph_set=font.getGlyphSet();glyphs={}
            for glyph_name in font.getGlyphOrder():
                pen=TTGlyphPen(glyph_set);glyph_set[glyph_name].draw(Cu2QuPen(pen,max_err=1,reverse_direction=True));glyphs[glyph_name]=pen.glyph()
            builder=FontBuilder(font['head'].unitsPerEm,isTTF=True);builder.setupGlyphOrder(font.getGlyphOrder());builder.setupGlyf(glyphs)
            for name in ['glyf','loca','maxp']:font[name]=builder.font[name]
            for name in ['CFF ','CFF2','VORG']:
                if name in font:del font[name]
            font.sfntVersion='\x00\x01\x00\x00';font['head'].glyphDataFormat=0
        family = f'VEGA Sample {key}'
        for n in font['name'].names:
            if n.nameID in [1,4,6,16]:
                value = family.replace(' ','') if n.nameID==6 else family
                n.string = value.encode(n.getEncoding())
        extension = 'otf' if 'CFF ' in font else 'ttf'
        if 'CFF ' in font:
            font.recalcBBoxes=False
            font['CFF '].cff.topDictIndex[0].FontBBox=[font['head'].xMin,font['head'].yMin,font['head'].xMax,font['head'].yMax]
        path = OUT/f'{key}.{extension}'; font.save(path)
        fonts[key] = {'family':family,'path':path,'extension':extension,'cmap':set(cmap)}
    (OUT/'font-origins.json').write_text(json.dumps(source_info,ensure_ascii=False,indent=2),encoding='utf-8')
    doc = Document(); section = doc.sections[0]
    for style in doc.styles:
        if style.type==1:
            style.font.color.rgb=RGBColor(0,0,0)
            for border in list(style.element.iter(qn('w:pBdr'))): border.getparent().remove(border)
    section.top_margin = section.bottom_margin = Inches(.7)
    doc.styles['Normal'].font.size = Pt(11)
    font_table = doc.part.part_related_by('http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable')
    font_table_xml = parse_xml(font_table.blob)
    for key, info in fonts.items():
        font_key = uuid.uuid5(uuid.NAMESPACE_URL,'vega-render-sample/'+key)
        data = bytearray(info['path'].read_bytes()); mask=font_key.bytes[::-1]
        for index in range(32): data[index] ^= mask[index%16]
        part = Part(PackURI(f'/word/fonts/{key}.odttf'),'application/vnd.openxmlformats-officedocument.obfuscatedFont',bytes(data),doc.part.package)
        rel = font_table.relate_to(part,'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font')
        node = OxmlElement('w:font'); node.set(qn('w:name'),info['family'])
        embed = OxmlElement('w:embedRegular'); embed.set(qn('r:id'),rel); embed.set(qn('w:fontKey'),'{'+str(font_key).upper()+'}'); embed.set(qn('w:subsetted'),'true')
        node.append(embed); font_table_xml.append(node)
    font_table._blob = serialize_part_xml(font_table_xml)
    for name in ['embedTrueTypeFonts','saveSubsetFonts']:
        doc.settings.element.append(OxmlElement('w:'+name))
    def paragraph(text, key='body', style=None):
        p=doc.add_paragraph(style=style)
        if key=='ar': p._p.get_or_add_pPr().append(OxmlElement('w:bidi'))
        groups=[]
        for char in text:
            selected=key if ord(char) in fonts[key]['cmap'] else 'body'
            if groups and groups[-1][0]==selected: groups[-1][1]+=char
            else: groups.append([selected,char])
        if key=='ar' and ' VEGA ' in text:
            arabic_text, _, latin_text=text.partition(' VEGA ')
            groups=[['ar',arabic_text],['body',' \u202aVEGA '+latin_text+'\u202c']]
        for selected, value in groups:
            run=p.add_run(value); run.font.name=fonts[selected]['family']
            rfonts=run._element.get_or_add_rPr().rFonts
            for slot in ['ascii','hAnsi','eastAsia','cs']: rfonts.set(qn('w:'+slot),fonts[selected]['family'])
            if selected=='ar': run._element.get_or_add_rPr().append(OxmlElement('w:rtl'))
            elif key=='ar':
                direction=OxmlElement('w:rtl');direction.set(qn('w:val'),'0');run._element.get_or_add_rPr().append(direction)
        return p
    paragraph(ast['title'],style='Title'); paragraph(ast['chapter'],style='Heading 1')
    paragraph(ast['paragraph']); paragraph(ast['dialogue']['speaker']); paragraph(ast['dialogue']['text'])
    table=doc.add_table(rows=1,cols=4); table.style='Table Grid'
    for cell,value in zip(table.rows[0].cells,['Кадр','Камера','Звук','Секунды']): cell.text=value
    for shot in ast['shots']:
        for cell,value in zip(table.add_row().cells,shot.values()): cell.text=str(value)
    for row in table.rows:
        for cell in row.cells:
            for p in cell.paragraphs:
                for run in p.runs: run.font.name=fonts['body']['family']; run.font.size=Pt(10)
    for sample in ast['samples']: paragraph(sample['mixed_text'],sample['language'])
    doc.save(OUT/'sample.docx')
    css = 'body{font-family:Vbody;line-height:1.6;color:#161616}h1{font-size:26pt}table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{border:1px solid #777;padding:8px;text-align:start;overflow-wrap:anywhere}p{margin:12px 0}@page{size:A4;margin:18mm}'
    font_assets = {}
    html_css=css; epub_css=css
    for key,info in fonts.items():
        data=info['path'].read_bytes(); ext=info['extension']; font_assets[f'{key}.{ext}']=data
        html_css += f'@font-face{{font-family:V{key};src:url(data:font/{ext};base64,{base64.b64encode(data).decode()})}}'
        epub_css += f'@font-face{{font-family:V{key};src:url({key}.{ext})}}'
    body=f'<h1>{html.escape(ast["title"])}</h1><h2>{ast["chapter"]}</h2><p>{ast["paragraph"]}</p><p><strong>{ast["dialogue"]["speaker"]}</strong><br/>{ast["dialogue"]["text"]}</p>'
    body+='<table><caption>Кадры первой сцены</caption><thead><tr>'+''.join(f'<th>{x}</th>' for x in ['Кадр','Камера','Звук','Секунды'])+'</tr></thead><tbody>'
    for shot in ast['shots']: body+='<tr>'+''.join(f'<td>{html.escape(str(x))}</td>' for x in shot.values())+'</tr>'
    body+='</tbody></table>'
    for sample in ast['samples']:
        lang=sample['language']; direction=sample['direction']
        body+=f'<p lang="{lang}" xml:lang="{lang}" dir="{direction}" style="font-family:V{lang},Vbody;font-size:16pt">{html.escape(sample["mixed_text"])}</p>'
    xhtml=f'<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="ru" xml:lang="ru"><head><title>{ast["title"]}</title><link rel="stylesheet" href="style.css"/></head><body>{body}</body></html>'
    (OUT/'sample.html').write_text('<!doctype html><html lang="ru"><meta charset="utf-8"><title>VEGA rendering sample</title><style>'+html_css+'</style><body>'+body+'</body></html>',encoding='utf-8')
    with zipfile.ZipFile(OUT/'sample.epub','w') as z:
        z.writestr('mimetype','application/epub+zip',compress_type=zipfile.ZIP_STORED)
        z.writestr('META-INF/container.xml','<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        z.writestr('EPUB/chapter.xhtml',xhtml); z.writestr('EPUB/style.css',epub_css)
        z.writestr('EPUB/nav.xhtml','<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ru" xml:lang="ru"><head><title>Содержание</title></head><body><nav epub:type="toc"><h1>Содержание</h1><ol><li><a href="chapter.xhtml">Возвращение света</a></li></ol></nav></body></html>')
        items=''
        for filename,data in font_assets.items():
            z.writestr('EPUB/'+filename,data); items+=f'<item id="font-{filename.split(".")[0]}" href="{filename}" media-type="font/{filename.split(".")[-1]}"/>'
        z.writestr('EPUB/font-license-metadata.json',json.dumps(source_info,ensure_ascii=False))
        for license_path in (Path(__file__).parent/'licenses').glob('*.txt'):
            z.writestr('EPUB/'+license_path.name,license_path.read_bytes())
            items+=f'<item id="license-{license_path.stem}" href="{license_path.name}" media-type="text/plain"/>'
        items+='<item id="licenses" href="font-license-metadata.json" media-type="application/json"/>'
        z.writestr('EPUB/package.opf',f'<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="ru"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:vega:rendering:1</dc:identifier><dc:title>{ast["title"]}</dc:title><dc:language>ru</dc:language><meta property="dcterms:modified">2026-10-17T00:00:00Z</meta></metadata><manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/>{items}</manifest><spine><itemref idref="chapter"/></spine></package>')
    epub_dir=OUT/'epub';epub_dir.mkdir(exist_ok=True)
    with zipfile.ZipFile(OUT/'sample.epub') as archive:
        for entry in archive.infolist():
            if not (epub_dir/entry.filename).resolve().is_relative_to(epub_dir.resolve()): raise ValueError('Unsafe generated EPUB path')
        archive.extractall(epub_dir)
    print('Created unified AST, DOCX with embedded fonts, HTML and EPUB')


if __name__=='__main__': main()
