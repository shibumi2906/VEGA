"""Safe UTF-8 FDX profile; unknown XML is retained, never fetched."""
import re
import xml.etree.ElementTree as ET
from . import block, offset, result
TYPES = {'Scene Heading': 'scene_heading', 'Action': 'action', 'Character': 'character', 'Dialogue': 'dialogue', 'Parenthetical': 'parenthetical', 'Transition': 'transition', 'Shot': 'shot', 'General': 'custom', 'Act': 'act_heading'}


def xml_tree(node):
    return dict(tag=node.tag, attributes=dict(node.attrib), text=node.text or '', tail=node.tail or '', children=[xml_tree(c) for c in node])


def safe_xml(data):
    text = data.decode('utf-8-sig', errors='strict')
    if re.search(r'<!\s*(DOCTYPE|ENTITY)', text, re.I): raise ValueError('xml_declarations_forbidden')
    root = ET.fromstring(text)
    pending, count = [(root, 0)], 0
    while pending:
        node, depth = pending.pop(); count += 1
        if depth > 64 or count > 100000: raise ValueError('xml_limit')
        pending.extend((child, depth+1) for child in node)
    return root


def parse(data):
    root = safe_xml(data)
    if root.tag != 'FinalDraft' or root.find('Content') is None: raise ValueError('fdx_root')
    blocks, source, unsupported = [], '', []
    def paragraph(p, parent=None):
        nonlocal source
        dual = p.find('DualDialogue')
        if dual is not None:
            d = block('dual_dialogue', '', offset(source), offset(source), parent=parent); blocks.append(d)
            group = None
            for child in dual:
                if child.tag != 'Paragraph': unsupported.append('DualDialogue/' + child.tag); continue
                if child.get('Type') == 'Character':
                    group = block('dialogue_group', '', offset(source), offset(source), parent=d['id']); blocks.append(group)
                if group is None: raise ValueError('fdx_dual_structure')
                paragraph(child, group['id'])
            if len([b for b in blocks if b['parentId'] == d['id']]) != 2: raise ValueError('fdx_dual_groups')
            d['source']['end'] = offset(source); return
        text_nodes = p.findall('Text'); text = ''.join(''.join(n.itertext()) for n in text_nodes)
        start = offset(source); source += text + '\n'; kind = TYPES.get(p.get('Type'), 'custom')
        if p.get('Type') not in TYPES: unsupported.append('Paragraph.Type:' + str(p.get('Type')))
        ext = {'fdxType': p.get('Type', 'General'), 'fdxAttributes': dict(p.attrib), 'fdxTextRuns': [{'text': ''.join(n.itertext()), 'attributes': dict(n.attrib)} for n in text_nodes], 'fdxChildren': [xml_tree(n) for n in p if n.tag != 'Text']}
        if p.get('Number'): ext['sceneNumber'] = p.get('Number')
        for child in p:
            if child.tag != 'Text': unsupported.append('Paragraph/' + child.tag)
        blocks.append(block(kind, text, start, offset(source)-1, parent=parent, extensions=ext))
    for child in root.find('Content'):
        if child.tag == 'Paragraph': paragraph(child)
        else:
            text = ''.join(child.itertext()); start = offset(source); source += text + '\n'
            blocks.append(block('custom', text, start, offset(source)-1, extensions={'fdxContentXml': xml_tree(child)})); unsupported.append('Content/' + child.tag)
    if blocks:
        blocks[0]['extensions']['fdxRootAttributes'] = dict(root.attrib)
        blocks[0]['extensions']['fdxRootChildren'] = [xml_tree(n) for n in root if n.tag != 'Content']
    for child in root:
        if child.tag != 'Content': unsupported.append('FinalDraft/' + child.tag)
    return result('vega-fdx-utf8-v1', source, blocks, unsupported)
