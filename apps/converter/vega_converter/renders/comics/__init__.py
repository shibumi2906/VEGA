"""Escaped comic HTML and editable ZIP. No remote resources or scripts."""
import base64,html,io,json,zipfile

def package(files):
 out=io.BytesIO()
 with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
  for name,data in files.items():
   if name.startswith('/') or '..' in name or '\\' in name:raise ValueError('package_path')
   z.writestr(name,data)
 return base64.b64encode(out.getvalue()).decode('ascii')

def render(request):
 d=request['document']; comic=d['content']; lang=next((l for l in comic.get('languageLayers',[]) if l['id']==d['languageLayerId']),None)
 if d['languageLayerId'] and lang is None:raise ValueError('comic_language')
 resources={r['versionId']:r for r in d['resources']};pages=[]
 for issue in comic['issues']:
  for ch in issue['chapters']:
   for c in ch['pages'] if comic['format']=='comic' else ch['chunks']:
    unit='mm' if comic['format']=='comic' else 'px';w=c['width'];h=c['height'];parts=[]
    for p in sorted(c['panels'],key=lambda p:p['order']):
     layers=[]
     for l in comic['imageLayers']:
      if l['panelId']==p['id']:
       r=resources[l['assetVersionId']];layers.append(f'<img alt="Panel artwork" src="data:image/png;base64,{r["bytes"]}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:{l["opacity"]}">')
     for o in sorted((lang or {}).get('objects',[]),key=lambda o:o['order']):
      if o['panelId']!=p['id']:continue
      path=''
      if o['path']:path=f'<svg viewBox="0 0 {o["width"]} {o["height"]}" style="position:absolute;inset:0;width:100%;height:100%"><path d="{html.escape(o["path"],quote=True)}" fill="white" stroke="black" stroke-width="0.3"/></svg>'
      layers.append(f'<div class="letter" data-object="{o["id"]}" dir="{lang["direction"]}" style="left:{o["x"]}{unit};top:{o["y"]}{unit};width:{o["width"]}{unit};height:{o["height"]}{unit};font-size:{o["fontSize"]}{unit};border-radius:{"40%" if o["kind"] in ("speech","thought") else "0"};background:{"transparent" if o["kind"]=="sfx" else "white"}">{path}<span style="position:relative">{html.escape(o["text"])}</span></div>')
     parts.append(f'<div style="position:absolute;left:{p["x"]}{unit};top:{p["y"]}{unit};width:{p["width"]}{unit};height:{p["height"]}{unit};border:0.2{unit} solid black;box-sizing:border-box">{"".join(layers)}</div>')
    body=f'<main class="page" style="width:{w}{unit};height:{h}{unit}">{"".join(parts)}</main>'
    pages.append({'id':c['id'],'width':w,'height':h,'unit':unit,'gapAfter':c.get('gapAfter',0),'body':body})
 style='<style>body{margin:0;background:white;color:black;font-family:StudioMono,StudioArabic,monospace}.page{position:relative;overflow:hidden;break-after:page}.letter{position:absolute;box-sizing:border-box;white-space:pre-wrap;overflow:hidden;border:0.2mm solid black;padding:1mm;line-height:1.6}*{box-sizing:border-box}</style>'
 return {'pages':pages,'style':style,'manifest':{k:v for k,v in d.items() if k!='resources'},'resources':d['resources']}

def editable(document):
 files={'manifest.json':json.dumps({k:v for k,v in document.items() if k!='resources'},ensure_ascii=False)}
 for r in document['resources']:files['resources/'+r['versionId']+'.png']=base64.b64decode(r['bytes'],validate=True)
 return package(files)
