import csv
import hashlib
import io
import subprocess
import tempfile
from pathlib import Path
from . import block, offset, result
from .pdf import reader
from .text import classify


def parse(data, max_pages=5, per_page_timeout=10, raster_size=2000):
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
            tsv=subprocess.run(['tesseract',str(prefix)+'.png','stdout','-l','eng+rus','--psm','6','tsv'],capture_output=True,text=True,timeout=per_page_timeout,check=True).stdout
            if len(tsv)>4*1024*1024: raise ValueError('ocr_output_limit')
            groups={}
            for row in csv.DictReader(io.StringIO(tsv),delimiter='\t',quoting=csv.QUOTE_NONE):
                if row.get('level')!='5' or not row.get('text','').strip(): continue
                key=(row['block_num'],row['par_num'],row['line_num']);groups.setdefault(key,[]).append(row)
            for rows in groups.values():
                text=' '.join(r['text'] for r in rows);start=offset(source);source+=text+'\n'
                x=min(int(r['left']) for r in rows);y=min(int(r['top']) for r in rows)
                right=max(int(r['left'])+int(r['width']) for r in rows);bottom=max(int(r['top'])+int(r['height']) for r in rows)
                confidence=max(0,min(.84,sum(float(r['conf']) for r in rows)/len(rows)/100));kind,_=classify(text)
                blocks.append(block(kind,text,start,offset(source)-1,page=page,bbox=[x,y,right,bottom],confidence=confidence,extensions={'ocr':True,'coordinateSpace':'raster-pixels','tesseract':version,'languages':['eng','rus'],'modelSha256':models}))
            Path(str(prefix)+'.png').unlink(missing_ok=True)
    return result('vega-ocr-tesseract-5.3.0-v1',source,blocks,['ocr-not-exact-text-import'],[dict(id='ocr-review',blockId=None,code='OCR_REQUIRES_MANUAL_REVIEW',required=True)])
