import csv
import hashlib
import io
import subprocess
import tempfile
import re
from pathlib import Path
from . import block, offset, result
from .pdf import reader
from .text import classify


def parse(data, max_pages=5, per_page_timeout=10, raster_size=2000, adaptive_layout=False):
    pdf=reader(data)
    if len(pdf.pages)>max_pages: raise ValueError('ocr_page_limit')
    version=subprocess.run(['tesseract','--version'],capture_output=True,text=True,timeout=3,check=True).stdout.splitlines()[0]
    models={lang:hashlib.sha256(Path('/usr/share/tesseract-ocr/5/tessdata/'+lang+'.traineddata').read_bytes()).hexdigest() for lang in ('eng','rus')}
    source='';blocks=[]
    with tempfile.TemporaryDirectory(prefix='vega-ocr-') as directory:
        folder=Path(directory);original=folder/'source.pdf';original.write_bytes(data)
        for page in range(1,len(pdf.pages)+1):
            prefix=folder/('page-'+str(page))
            subprocess.run(['pdftoppm','-f',str(page),'-l',str(page),'-singlefile','-scale-to',str(raster_size),'-png',str(original),str(prefix)],capture_output=True,timeout=per_page_timeout,check=True)
            def recognize(psm):
                tsv=subprocess.run(['tesseract',str(prefix)+'.png','stdout','-l','rus+eng' if adaptive_layout else 'eng+rus','--psm',str(psm),'tsv'],capture_output=True,text=True,timeout=per_page_timeout,check=True).stdout
                if len(tsv)>4*1024*1024: raise ValueError('ocr_output_limit')
                groups={}
                for row in csv.DictReader(io.StringIO(tsv),delimiter='\t',quoting=csv.QUOTE_NONE):
                    if row.get('level')!='5' or not row.get('text','').strip(): continue
                    key=(row['block_num'],row['par_num'],row['line_num']);groups.setdefault(key,[]).append(row)
                return list(groups.values())
            groups=recognize(3 if adaptive_layout else 6)
            def score(groups):
                # Compare confidently recognized words rather than rewarding artwork glyphs.
                return sum(len(letters)*(max(0,float(r['conf']))/100)**2
                           for rows in groups for r in rows
                           for letters in [re.sub(r'[^\w]|[\d_]', '', r['text'])]
                           if len(letters)>=3 and float(r['conf'])>=60)
            if adaptive_layout:
                uniform=recognize(6)
                if score(uniform)>score(groups)*1.15: groups=uniform
            if adaptive_layout and score(groups)<80:
                sparse=recognize(11)
                if score(sparse)>score(groups): groups=sparse
            for rows in groups:
                text=' '.join(r['text'] for r in rows);start=offset(source);source+=text+'\n'
                x=min(int(r['left']) for r in rows);y=min(int(r['top']) for r in rows)
                right=max(int(r['left'])+int(r['width']) for r in rows);bottom=max(int(r['top'])+int(r['height']) for r in rows)
                raw_confidence=max(0,min(1,sum(float(r['conf']) for r in rows)/len(rows)/100))
                confidence=min(.84,raw_confidence);kind,_=classify(text)
                blocks.append(block(kind,text,start,offset(source)-1,page=page,bbox=[x,y,right,bottom],confidence=confidence,extensions={'ocr':True,'coordinateSpace':'raster-pixels','tesseract':version,'languages':['eng','rus'],'modelSha256':models,'wordConfidence':raw_confidence,'ocrParagraph':[rows[0]['block_num'],rows[0]['par_num']]}))
            Path(str(prefix)+'.png').unlink(missing_ok=True)
    return result('vega-ocr-tesseract-5.3.0-v2' if adaptive_layout else 'vega-ocr-tesseract-5.3.0-v1',source,blocks,['ocr-not-exact-text-import'],[dict(id='ocr-review',blockId=None,code='OCR_REQUIRES_MANUAL_REVIEW',required=True)])
