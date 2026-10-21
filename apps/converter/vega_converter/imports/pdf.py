import io
import math
from collections import Counter
from pypdf import PdfReader
from . import block, offset, result
from .text import classify


def reader(data):
    pdf=PdfReader(io.BytesIO(data),strict=True)
    if pdf.is_encrypted or not 0<len(pdf.pages)<=50: raise ValueError('pdf_encrypted_or_page_limit')
    return pdf


def parse(data):
    pdf=reader(data); fragments=[]; unsupported=[]
    for number,page in enumerate(pdf.pages,1):
        width,height=float(page.mediabox.width),float(page.mediabox.height)
        if not 0<width<=2000 or not 0<height<=2000: raise ValueError('pdf_geometry_limit')
        rows=[]
        def visitor(text,cm,tm,font,size):
            if not text.strip(): return
            x=tm[4]*cm[0]+tm[5]*cm[2]+cm[4]; y=tm[4]*cm[1]+tm[5]*cm[3]+cm[5]
            if not all(math.isfinite(v) for v in (x,y,size)): raise ValueError('pdf_geometry_invalid')
            rotated=bool(cm[1] or cm[2] or tm[1] or tm[2] or page.rotation)
            for index,line in enumerate(text.splitlines()):
                if line.strip(): rows.append((y-index*size*1.2,x,line,size,rotated))
        page.extract_text(visitor_text=visitor)
        if not rows: raise ValueError('OCR_REQUIRED')
        rows.sort(key=lambda row:(-round(row[0],1),row[1]))
        for y,x,text,size,rotated in rows: fragments.append((number,x,y,text,size,rotated,width,height))
        if page.images: unsupported.append('pdf-images-not-extracted')
    repeats=Counter(text.strip() for _,_,y,text,_,_,_,height in fragments if y>height*.9 or y<height*.1)
    source='';blocks=[]
    for number,x,y,text,size,rotated,width,height in fragments:
        kind,confidence=classify(text.strip()); start=offset(source);source+=text+'\n'
        header=repeats[text.strip()]>1 and (y>height*.9 or y<height*.1)
        if header: kind,confidence='note',.6
        if rotated: confidence=min(confidence,.5);unsupported.append('rotated-text-reading-order')
        blocks.append(block(kind,text,start,offset(source)-1,page=number,bbox=[x,y,x+len(text)*size*.6,y+size],confidence=confidence,
                            extensions={'geometry':'baseline-estimate','pageWidth':width,'pageHeight':height,'repeatedHeaderFooter':header}))
    issues=[dict(id='pdf-review',blockId=None,code='PDF_READING_ORDER_REVIEW',required=True)]
    return result('vega-pdf-pypdf-6.21.1-v1',source,blocks,unsupported,issues)
