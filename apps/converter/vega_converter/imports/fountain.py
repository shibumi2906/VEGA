"""Fountain 1.1 typed profile, with retained extensions and explicit unsupported syntax."""
import re
from . import block, offset, result


def inline(value):
    tokens = re.split(r'(\\.|\*\*\*|\*\*|\*|_)', value)
    active = []
    runs = []
    markers = {'*': ['em'], '**': ['strong'], '***': ['strong', 'em'], '_': ['underline']}
    for token in tokens:
        if not token:
            continue
        if token in markers:
            # Only paired, non-space-delimited markers are formatting. Unmatched literals survive.
            if token not in active and value.count(token) < 2:
                runs.append(dict(text=token, marks=sorted({m for t in active for m in markers[t]})))
            elif token in active:
                active.remove(token)
            else:
                active.append(token)
        else:
            text = token[1:] if token.startswith('\\') and len(token) == 2 else token
            runs.append(dict(text=text, marks=sorted({m for t in active for m in markers[t]})))
    return ''.join(r['text'] for r in runs), runs


def parse(source):
    source = source.replace('\r\n', '\n').replace('\r', '\n')
    blocks, unsupported = [], []
    chunks = list(re.finditer(r'\S[^\n]*(?:\n(?!\s*\n)[^\n]*)*', source))
    for index, chunk in enumerate(chunks):
        raw = chunk.group(0)
        lines = raw.split('\n')
        first = lines[0].strip()
        start, end = offset(source[:chunk.start()]), offset(source[:chunk.end()])
        ext = {}
        kind, value = 'action', raw
        if index == 0 and re.match(r'(?i)(title|credit|author|authors|source|draft date|contact|copyright|notes):', first):
            kind = 'custom'; ext = {'fountainKind': 'title'}
        elif first.startswith('/*') and raw.rstrip().endswith('*/'):
            kind, value = 'hidden_note', raw[2:raw.rfind('*/')].strip(); ext = {'hidden': True}
        elif first.startswith('[[') and raw.rstrip().endswith(']]'):
            kind, value = 'note', raw[2:raw.rfind(']]')].strip()
        elif first.startswith('#'):
            kind, value = 'sequence_heading', first.lstrip('#').strip(); ext = {'sectionDepth': len(first)-len(first.lstrip('#'))}
        elif first.startswith('=') and not first.startswith('==='):
            kind, value = 'note', first[1:].strip(); ext = {'fountainKind': 'synopsis'}
        elif first.startswith('==='):
            kind, value = 'custom', ''; ext = {'fountainKind': 'page_break'}
        elif first.startswith('~'):
            kind, value = 'custom', raw[1:]; ext = {'fountainKind': 'lyric'}
        elif first.startswith('>') and first.endswith('<'):
            value = first[1:-1].strip(); ext = {'centered': True}
        elif first.startswith('>') or first.isupper() and first.endswith('TO:'):
            kind, value = 'transition', first.lstrip('>').strip()
        elif re.match(r'(?i)^(INT\.?/EXT|INT/EXT|INT|EXT|EST|I/E)[. ]', first) or re.match(r'^\.[^.]', first):
            kind, value = 'scene_heading', first[1:] if first.startswith('.') else first
            number = re.search(r'\s+#([A-Za-z0-9.-]+)#$' , value)
            if number:
                ext['sceneNumber'] = number.group(1); value = value[:number.start()]
        elif first.startswith('!'):
            value = raw[1:]
        elif len(lines) > 1 and (first.startswith('@') or first.rstrip(' ^').isupper() and any(c.isalpha() for c in first)):
            dual = first.endswith('^')
            name = first.lstrip('@').rstrip(' ^')
            extension = re.search(r"\s+\((V\.O\.|O\.S\.|CONT'D)\)$", name)
            attrs = {'extension': extension.group(1) if extension else 'none'}
            if extension:
                name = name[:extension.start()]
            group = [block('character', name, start, start+offset(lines[0]), extensions=attrs)]
            cursor = chunk.start() + len(lines[0]) + 1
            for line in lines[1:]:
                text, runs = inline(line)
                group.append(block('parenthetical' if line.strip().startswith('(') and line.strip().endswith(')') else 'dialogue', text,
                                   offset(source[:cursor]), offset(source[:cursor+len(line)]), extensions={'runs': runs}))
                cursor += len(line)+1
            if dual:
                prior = len(blocks)-1
                while prior >= 0 and blocks[prior]['type'] in ('dialogue', 'parenthetical'):
                    prior -= 1
                if prior >= 0 and blocks[prior]['type'] == 'character':
                    previous = blocks[prior:]; del blocks[prior:]
                    dual_node = block('dual_dialogue', '', previous[0]['source']['start'], end)
                    g1 = block('dialogue_group', '', previous[0]['source']['start'], previous[-1]['source']['end'], parent=dual_node['id'])
                    g2 = block('dialogue_group', '', start, end, parent=dual_node['id'])
                    for b in previous: b['parentId'] = g1['id']
                    for b in group: b['parentId'] = g2['id']
                    blocks.extend([dual_node, g1, *previous, g2, *group]); continue
                unsupported.append('dual-dialogue-without-preceding-dialogue')
            blocks.extend(group); continue
        if '[[' in value and kind != 'note': unsupported.append('inline-note-preserved-as-literal')
        if '/*' in value and kind != 'hidden_note': unsupported.append('inline-boneyard-preserved-as-literal')
        text, runs = inline(value) if kind not in ('custom', 'hidden_note', 'note') else (value, [])
        if runs: ext['runs'] = runs
        blocks.append(block(kind, text, start, end, extensions=ext))
    return result('vega-fountain-1.1-v1', source, blocks, unsupported)
