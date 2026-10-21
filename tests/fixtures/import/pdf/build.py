from pathlib import Path
import json
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, NameObject, DecodedStreamObject
ROOT=Path(__file__).parent
pages=[[(50,780,'VEGA HEADER'),(50,720,'INT. ROOM - DAY'),(220,680,'ALICE'),(160,650,'Hello there.'),(50,600,'A door opens.')],[(50,780,'VEGA HEADER'),(50,720,'EXT. PORT - NIGHT'),(220,680,'BOB'),(160,650,'The ship arrives.'),(50,600,'He walks away.')]]
writer=PdfWriter()
font=DictionaryObject({NameObject('/Type'):NameObject('/Font'),NameObject('/Subtype'):NameObject('/Type1'),NameObject('/BaseFont'):NameObject('/Helvetica')})
for rows in pages:
    page=writer.add_blank_page(width=595,height=842)
    page[NameObject('/Resources')]=DictionaryObject({NameObject('/Font'):DictionaryObject({NameObject('/F1'):writer._add_object(font)})})
    content='\n'.join(f'BT /F1 12 Tf 1 0 0 1 {x} {y} Tm ({text}) Tj ET' for x,y,text in rows)
    stream=DecodedStreamObject();stream.set_data(content.encode('ascii'));page[NameObject('/Contents')]=writer._add_object(stream)
writer.write(ROOT/'profile.pdf')
expected=[{'page':i+1,'text':text,'type':'note' if text=='VEGA HEADER' else 'scene_heading' if text.startswith(('INT.','EXT.')) else 'character' if text.isupper() else 'dialogue' if x==160 else 'action'} for i,rows in enumerate(pages) for x,y,text in rows]
(ROOT/'annotations.json').write_text(json.dumps(expected,indent=2)+'\n',encoding='utf-8')
