"""Deterministic synthetic DOCX fixture, no office application or network required."""
from pathlib import Path
import zipfile
ROOT = Path(__file__).parent
parts = {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    'word/document.xml': '''<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:pPr><w:pStyle w:val="SceneHeading"/></w:pPr><w:r><w:t>INT. ROOM - DAY</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Character"/></w:pPr><w:r><w:t>ALICE</w:t></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Dialogue"/></w:pPr><w:r><w:t>Hello &amp; welcome.</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Table cell survives.</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:pPr><w:pStyle w:val="VendorStyle"/></w:pPr><w:hyperlink><w:r><w:t>Linked text survives.</w:t></w:r></w:hyperlink></w:p>
</w:body></w:document>''',
    'word/header1.xml': '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Header retained.</w:t></w:r></w:p></w:hdr>',
    'word/_rels/document.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="hyperlink" Target="http://127.0.0.1:1/do-not-fetch" TargetMode="External"/></Relationships>',
}
with zipfile.ZipFile(ROOT/'profile.docx','w',compression=zipfile.ZIP_DEFLATED) as archive:
    for name, text in parts.items():
        entry=zipfile.ZipInfo(name,date_time=(2026,1,1,0,0,0));entry.compress_type=zipfile.ZIP_DEFLATED
        archive.writestr(entry,text.encode('utf-8'))
