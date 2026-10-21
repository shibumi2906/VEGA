import base64
import subprocess
import tempfile
from pathlib import Path
from .pdf import reader


def render(data,page):
    pdf=reader(data)
    if not isinstance(page,int) or isinstance(page,bool) or not 1<=page<=len(pdf.pages): raise ValueError('source_page')
    box=pdf.pages[page-1].mediabox
    if not 0<float(box.width)<=2000 or not 0<float(box.height)<=2000: raise ValueError('source_geometry')
    with tempfile.TemporaryDirectory(prefix='vega-source-') as directory:
        folder=Path(directory);original=folder/'source.pdf';original.write_bytes(data)
        subprocess.run(['pdftoppm','-f',str(page),'-l',str(page),'-singlefile','-scale-to','1600','-png',str(original),str(folder/'page')],capture_output=True,timeout=10,check=True)
        image=(folder/'page.png').read_bytes()
        if len(image)>4*1024*1024: raise ValueError('source_image_limit')
        return {'image':base64.b64encode(image).decode('ascii'),'page':page}
