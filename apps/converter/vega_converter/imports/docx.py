import io
import zipfile
from . import block, offset, result
from .fdx import safe_xml
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
STYLES = {'sceneheading':'scene_heading','action':'action','character':'character','dialogue':'dialogue','parenthetical':'parenthetical','transition':'transition','shot':'shot','heading1':'act_heading','heading2':'sequence_heading','normal':'action'}


def parse(data):
    blocks, source, unsupported = [], '', []
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) > 500 or len({e.filename for e in entries}) != len(entries) or sum(e.file_size for e in entries) > 16*1024*1024: raise ValueError('docx_zip_limit')
        if any(e.flag_bits & 1 or e.file_size > max(e.compress_size,1)*200 for e in entries): raise ValueError('docx_zip_entry')
        if 'word/document.xml' not in archive.namelist(): raise ValueError('docx_document_missing')
        styles = {}
        if 'word/styles.xml' in archive.namelist():
            for s in safe_xml(archive.read('word/styles.xml')).findall(W+'style'):
                name = s.find(W+'name'); styles[s.get(W+'styleId')] = name.get(W+'val') if name is not None else s.get(W+'styleId')
        parts = ['word/document.xml'] + sorted(n for n in archive.namelist() if n.startswith(('word/header','word/footer','word/footnotes','word/endnotes','word/comments')) and n.endswith('.xml'))
        for part in parts:
            root = safe_xml(archive.read(part))
            if part != 'word/document.xml': unsupported.append('retained-auxiliary-part:'+part)
            for p in root.iter(W+'p'):
                value = ''
                for n in p.iter():
                    if n.tag == W+'t': value += n.text or ''
                    elif n.tag == W+'tab': value += '\t'
                    elif n.tag in (W+'br',W+'cr'): value += '\n'
                if not value.strip(): continue
                style = p.find('./'+W+'pPr/'+W+'pStyle'); style_id = style.get(W+'val') if style is not None else 'Normal'
                name = (styles.get(style_id) or style_id).replace(' ','').lower()
                kind = STYLES.get(name,'action'); confidence = 1.0 if name in STYLES else .65
                if name not in STYLES: unsupported.append('paragraph-style:'+str(style_id))
                start = offset(source); source += value+'\n'
                blocks.append(block(kind,value,start,offset(source)-1,confidence=confidence,extensions={'docxPart':part,'styleId':style_id}))
            if any(n.tag == W+'drawing' for n in root.iter()): unsupported.append('drawing-not-rendered:'+part)
            if any(n.tag == W+'tbl' for n in root.iter()): unsupported.append('table-layout-flattened-text-retained:'+part)
        for e in entries:
            if e.filename.endswith('.rels'):
                rels=safe_xml(archive.read(e))
                if any(n.get('TargetMode')=='External' for n in rels): unsupported.append('external-relationships-not-fetched')
            if e.filename.startswith(('word/embeddings/','word/media/')): unsupported.append('nontext-part:'+e.filename)
    return result('vega-docx-xml-v1',source,blocks,unsupported)
