"""Independent XML allowlist used before Chrome renders coloring output."""
import base64,re,struct,zlib,xml.etree.ElementTree as ET

def inspect_svg(svg):
 if not isinstance(svg,str) or len(svg)>16000000 or '<!DOCTYPE' in svg.upper() or '<!ENTITY' in svg.upper():raise ValueError('svg_document')
 root=ET.fromstring(svg)
 tags={'svg','title','desc','path','image','text','defs','clipPath','rect','g','style'}
 attrs={'xmlns','width','height','viewBox','id','d','stroke','stroke-width','fill','stroke-linejoin','x','y','opacity','href','font-size','font-family','class','transform','clip-path'}
 for node in root.iter():
  if node.tag.split('}')[-1] not in tags:raise ValueError('svg_element')
  if node.tag.split('}')[-1]=='style':
   font=r'@font-face\{font-family:(?:StudioMono|StudioArabic);src:url\(data:font/ttf;base64,[A-Za-z0-9+/=]+\)\}'
   if not re.fullmatch('(?:'+font+r')+(?:svg\{font-family:StudioMono,StudioArabic\})?',node.text or ''):raise ValueError('svg_style')
  for key,val in node.attrib.items():
   if key not in attrs:raise ValueError('svg_attribute')
   if key=='clip-path' and val!='url(#print-mask)':raise ValueError('svg_clip')
   if key=='href' and not val.startswith('data:image/png;base64,'):raise ValueError('svg_remote')
   if key not in {'href','d','id','clip-path'} and any(s in val.lower() for s in ['url(','javascript:','http:','https:']):raise ValueError('svg_url')
 return {'safe':True,'width':root.attrib['width'],'height':root.attrib['height'],'paths':sum(n.tag.endswith('path') for n in root.iter())}

def png_ppi(data,ppi):
 if not 72<=ppi<=1200 or data[:8]!=b'\x89PNG\r\n\x1a\n':raise ValueError('png_ppi')
 out=data[:8];at=8
 while at<len(data):
  size=struct.unpack('>I',data[at:at+4])[0];kind=data[at+4:at+8];chunk=data[at:at+12+size];at+=12+size
  if kind==b'pHYs':continue
  out+=chunk
  if kind==b'IHDR':
   payload=b'pHYs'+struct.pack('>IIB',round(ppi/.0254),round(ppi/.0254),1);out+=struct.pack('>I',9)+payload+struct.pack('>I',zlib.crc32(payload)&0xffffffff)
 return base64.b64encode(out).decode('ascii')
