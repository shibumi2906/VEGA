from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
ROOT=Path(__file__).parent
image=Image.new('RGB',(1200,1600),'white');draw=ImageDraw.Draw(image)
font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',36)
lines=['INT. ROOM - DAY','ALICE','Hello from the scanned page.','A door opens.']
for i,line in enumerate(lines):draw.text((100,150+i*100),line,font=font,fill='black')
image.save(ROOT/'scanned.pdf','PDF',resolution=150)
(ROOT/'expected.txt').write_text('\n'.join(lines)+'\n',encoding='utf-8')
