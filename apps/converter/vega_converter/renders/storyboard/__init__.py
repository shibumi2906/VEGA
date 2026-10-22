"""Flowing caption boards; placeholders explicitly marked."""
import html


def render(document):
    board = document['content']
    resources = {r['versionId']: r for r in document['resources']}
    body = '<h1>' + html.escape(board['title']) + '</h1>'
    time = 0
    for number, panel in enumerate(board['panels'], 1):
        end = time + panel['durationMs']
        caption = f'{number} / {time}–{end} ms'
        if panel['imageVersionId']:
            resource = resources[panel['imageVersionId']]
            image = '<img alt="Storyboard panel" src="data:image/png;base64,' + resource['bytes'] + '">'
        else:
            image = '<div class="placeholder">PLACEHOLDER IMAGE — NOT FINAL ANIMATION</div>'
        body += '<section><h2>' + caption + '</h2>' + image + '<p>' + html.escape(panel['description']) + '</p><p>' + html.escape(panel['camera'] + ' / ' + panel['location'] + ' / ' + ', '.join(panel['characters'])) + '</p><p>VFX: ' + html.escape(panel['vfx']) + '</p><p>' + html.escape(panel['notes']) + '</p><small>Source ' + html.escape(panel['source']['revisionId'] + ' / ' + panel['source']['fragmentId']) + '</small></section>'
        time = end
    return '<!doctype html><meta charset="utf-8"><style>@page{size:A4;margin:16mm}body{font:11pt StudioMono,StudioArabic;line-height:1.6;overflow-wrap:anywhere}section{break-before:page}h2{font-size:14pt;break-after:avoid}p{white-space:pre-wrap;orphans:3;widows:3}img{max-width:100%;max-height:110mm}.placeholder{border:2px dashed #777;padding:20mm 5mm;color:#555}small{font-size:8pt}</style>' + body
