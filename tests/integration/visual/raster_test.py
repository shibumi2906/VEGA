"""Pixel-level checks for the production stdlib renderer (no extra dependencies)."""
import base64,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[3]/'apps'/'converter'))
from vega_converter.renders.images import encode,decode,edit
class RasterChecks(unittest.TestCase):
 def request(self,pixels,ops,width=2,height=2,layers=None):
  return edit({'bytes':base64.b64encode(encode(width,height,bytearray(pixels))).decode(),'spec':{'schemaVersion':1,'ppi':300,'operations':ops},'layers':layers or {}})
 def pixels(self,result):return decode(base64.b64decode(result['bytes']))[2]
 def test_crop_and_nearest_scale(self):
  source=[10,20,30,255,40,50,60,255,70,80,90,255,100,110,120,255]
  out=self.request(source,[{'type':'crop','x':1,'y':0,'width':1,'height':2},{'type':'scale','width':2,'height':4}])
  self.assertEqual(list(self.pixels(out)[:8]),[40,50,60,255]*2);self.assertEqual(list(self.pixels(out)[-8:]),[100,110,120,255]*2)
  self.assertAlmostEqual(out['widthMm'],2*25.4/300)
 def test_mask_blocks_brush_and_color(self):
  source=[10,20,30,255]*16
  out=self.request(source,[{'type':'mask','x':1,'y':1,'radius':1,'value':0},{'type':'brush','x':1,'y':1,'radius':3,'color':'#FF0000'},{'type':'color','brightness':.2,'saturation':0}],4,4)
  self.assertEqual(list(self.pixels(out)[20:24]),[10,20,30,255]);self.assertNotEqual(list(self.pixels(out)[:4]),[10,20,30,255])
  self.assertEqual(decode(base64.b64decode(out['mask']))[2][20],0)
 def test_layer_source_over_alpha(self):
  layer=base64.b64encode(encode(1,1,bytearray([255,0,0,128]))).decode()
  out=self.request([0,255,0,128],[{'type':'layer','assetVersionId':'layer','x':0,'y':0,'opacity':1}],1,1,{'layer':layer})
  self.assertEqual(list(self.pixels(out)),[170,85,0,192])
 def test_invalid_size_crop_svg(self):
  with self.assertRaises(ValueError):self.request([0,0,0,255]*4,[{'type':'scale','width':0,'height':5}])
  with self.assertRaises(ValueError):self.request([0,0,0,255]*4,[{'type':'crop','x':1,'y':1,'width':2,'height':2}])
  with self.assertRaises(ValueError):decode(b'<svg onload="alert(1)"/>')
if __name__=='__main__':unittest.main(verbosity=2)
