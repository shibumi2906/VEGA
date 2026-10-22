"""Local deterministic image similarity and PDF physical boxes. No external monitoring."""
import base64,io
from ..images import decode

def fingerprint(data):
 w,h,pixels=decode(data);bits=0
 for y in range(8):
  for x in range(8):
   def grey(xx):
    off=(min(h-1,int((y+.5)*h/8))*w+min(w-1,int(xx*w/9)))*4
    r,g,b,a=pixels[off:off+4]
    return (r*299+g*587+b*114)*a+255000*(255-a)
   bits=(bits<<1)|int(grey(x+.5)>grey(x+1.5))
 return {'method':'dhash-8x8-v1','width':w,'height':h,'fingerprint':f'{bits:016x}'}

def pdf_boxes(data,profile):
 from pypdf import PdfReader,PdfWriter
 from pypdf.generic import RectangleObject
 reader=PdfReader(io.BytesIO(data));writer=PdfWriter()
 for p in reader.pages:
  w=float(p.mediabox.width);h=float(p.mediabox.height);r=profile['trim'];s=72/25.4
  p.trimbox=RectangleObject([r['x']*s,h-(r['y']+r['height'])*s,(r['x']+r['width'])*s,h-r['y']*s]);p.bleedbox=RectangleObject([0,0,w,h]);writer.add_page(p)
 out=io.BytesIO();writer.write(out);return base64.b64encode(out.getvalue()).decode('ascii')
