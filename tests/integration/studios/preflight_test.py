"""Independent converter security and physical metadata checks, stdlib only."""
import base64,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[3]/'apps'/'converter'))
from vega_converter.preflight.coloring import inspect_svg,png_ppi
from vega_converter.renders.images import encode
from vega_converter.renders.products import fingerprint
class StudioChecks(unittest.TestCase):
 def svg(self,body):return '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="150mm">'+body+'</svg>'
 def test_reject_active_external_content(self):
  for body in ['<script>alert(1)</script>','<image href="https://example.com/x.png"/>','<g onclick="alert(1)"/>','<style>@font-face{font-family:StudioMono;src:url(file:///secret)}</style>','<style>@font-face{font-family:StudioMono;src:url(https://example.com/font)}</style>']:
   with self.assertRaises(ValueError):inspect_svg(self.svg(body))
 def test_allowed_generated_style_and_path(self):
  style='@font-face{font-family:StudioMono;src:url(data:font/ttf;base64,AA==)}svg{font-family:StudioMono,StudioArabic}'
  result=inspect_svg(self.svg('<style>'+style+'</style><path d="M0 0 L10 0 L10 10 Z" fill="none"/>'))
  self.assertTrue(result['safe']);self.assertEqual(result['paths'],1)
 def test_png_resolution_and_fingerprint(self):
  data=encode(9,8,bytearray([0,0,0,255]*72));out=base64.b64decode(png_ppi(data,300));at=out.index(b'pHYs');self.assertEqual(int.from_bytes(out[at+4:at+8],'big'),11811)
  self.assertEqual(fingerprint(data)['fingerprint'],'0000000000000000')
  gradient=bytearray()
  for y in range(8):
   for x in range(9):gradient.extend([255-x*25]*3+[255])
  self.assertEqual(fingerprint(encode(9,8,gradient))['fingerprint'],'ffffffffffffffff')
if __name__=='__main__':unittest.main()
