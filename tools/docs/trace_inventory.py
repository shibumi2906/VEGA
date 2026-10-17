"""Preserve source clauses with provenance; explicit dispositions live in review rules.

This inventories source text, not implemented features or passed product tests.
"""
from __future__ import annotations
import argparse
import csv
import hashlib
import json
from pathlib import Path
import re
from functools import cache

ROOT = Path(__file__).resolve().parents[2]
SOURCE = '12_Исходная_спецификация.md'
FIELDS = ['requirement_id', 'source_file', 'source_line', 'source_section', 'source_quote',
          'kind', 'review_stage', 'disposition', 'decision_id', 'current_text',
          'related_requirement_ids', 'implementation_stages', 'acceptance_ids',
          'target_document', 'implementation_status', 'test_status']

# Stage ownership is by source section, not by current file order.
AREAS = {
    '0': ('1;161;176', '01_Продукт_и_границы.md', 'UI-001;ADP-002'),
    '1': ('161;176', '01_Продукт_и_границы.md', 'ADP-002;VER-004'),
    '2': ('17;18;19;20;21;22;23;24;25;26;27;28;29', '09_Безопасность_и_права.md', 'AUTH-001;ORG-001;ORG-005'),
    '3': ('44;45;46;47;48;49', '05_Модель_данных.md', 'CAN-001;CAN-002;CAN-003;CAN-004;CAN-005'),
    '4': ('30;31;32;33;50;51;52;53;54;55;56;57;58;59;60;61;62', '05_Модель_данных.md', 'VER-001;VER-002;VER-003;VER-004;VER-005;VER-006'),
    '5': ('50;88;97;109;112;128;136;137', '19_Техническая_спецификация.md', 'ADP-002'),
    '6': ('88;89;90;91;92;93;94;95;96', '19_Техническая_спецификация.md', 'ADP-001;ADP-004;ADP-005;ADP-006;ADP-007'),
    '7': ('74;75;76;77;78;79;80;81;82;153;154;155;156', '07_AI_конвейер.md', 'AI-001;AI-002;AI-003;AI-004;AI-005;AI-006;AI-007;AI-008;AI-009;AI-010'),
    '8': ('11;26;50;162;163', '08_Экраны_и_Carbon.md', 'UI-001;UI-002;UI-003;UI-004'),
    '9': ('51;52;53;54;55;61', '19_Техническая_спецификация.md', 'VER-006;ORG-002'),
    '10': ('8;9;12;13;14;15;16;39;40;41;42', '04_Архитектура.md', 'OPS-005'),
    '11': ('9;17;25;30;33;45;46', '05_Модель_данных.md', 'VER-001;VER-003'),
    '12': ('15;40;138;139;140;141;142;143;144', '06_API_события_и_интеграции.md', 'AI-009;SEC-006;DST-001;DST-002'),
    '13': ('34;35;36;136;137;138;147', '19_Техническая_спецификация.md', 'SEC-003;ORG-006'),
    '14': ('14;63;64;65;66;67;68;69;70;71;72;73;95;96;133', '10_Форматы_локализация_и_выпуск.md', 'IN-004;SCR-010;PRD-001'),
    '15': ('17;18;19;20;21;22;23;24;25;26;27;28;35;36;75;162', '09_Безопасность_и_права.md', 'SEC-001;SEC-002;SEC-003;SEC-004;SEC-005;RGT-001'),
    '16': ('13;62;145;149;150;151;164;165;166;167', '17_Эксплуатация.md', 'OPS-001;OPS-002;OPS-003;OPS-004;OPS-005'),
    '17': ('10;161;162;163;164;165;166;167;168;169;170', '11_Тестирование.md', 'UI-004;OPS-004'),
    '18': ('167;168;169;170;171;172;176', '18_Восстановление_исходных_требований.md', ''),
    '19': ('1;176', '21_Пошаговая_реализация.md', ''),
    '20': ('26;50;78;91;134;135;137;143', '08_Экраны_и_Carbon.md', 'UI-001;UI-002;UI-003'),
    '21': ('10;64;65;66;67;68', '11_Тестирование.md', 'IN-004;RGT-001'),
    '22': ('3;4;5;6;7;161', '15_Матрица_трассировки.md', ''),
    '23': ('145;153;156;159;160', '13_Решения_риски_и_открытые_вопросы.md', ''),
    '24': ('173;176', '00_Состав_комплекта.md', ''),
    '25': ('161', '10_Форматы_локализация_и_выпуск.md', ''),
    '26': ('176', '16_Приемка_без_технических_знаний.md', ''),
}
STUDIO = {
    '5.1': ('26;29;137;140;147', 'ORG-002'),
    '5.2': ('44;45;46;47;48;49;97', 'CAN-001'),
    '5.3': ('50;51;52;53;54;55;56;57;58;59;60;61;62;63;64;65;66;67;68;69;70;71;72;73;80', 'SCR-002;SCR-003;SCR-010'),
    '5.4': ('93;94;95;96', 'ADP-002'),
    '5.5': ('100;101;102;103', 'ADP-002;LOC-007'),
    '5.6': ('104;105;106', 'ADP-002;PRD-001'),
    '5.7': ('97;98;99', 'ADP-002;RGT-001'),
    '5.8': ('109;110;111', 'ADP-002'),
    '5.9': ('107;108', 'PRD-001;PRD-002;PRD-003'),
    '5.10': ('112;113;114;115;116;117;156;157;158', 'ADP-002'),
    '5.11': ('128;129;130;131;132;133;134;135', 'PRD-001;PRD-002'),
    '5.12': ('122;123;124;125;126;127', 'LOC-001;LOC-002;LOC-003;LOC-004;LOC-005;LOC-006;LOC-007'),
    '5.13': ('55;136;137', 'ORG-001;ORG-005'),
}


def units(path: Path):
    section, chapter, acceptance = 'preamble', '0', ''
    prefix = path.name[:2]
    for number, raw in enumerate(path.read_text(encoding='utf-8-sig').splitlines(), 1):
        line = raw.strip()
        if not line:
            continue
        heading = re.match(r'^#{2,6}\s+(.*)', line)
        if heading:
            title = heading[1]
            numeric = re.match(r'^(\d+(?:\.\d+)*)\.', title)
            if numeric:
                section = numeric[1]
                chapter = section.split('.')[0]
                acceptance = ''
            elif re.match(r'AC-\d{3}\.', title):
                acceptance = title.split('.')[0]
                section = f'18/{acceptance}'
            else:
                section = section.split('/')[0] + '/' + title
            continue
        if line.startswith('#'):
            continue
        if path.suffix == '.txt':
            heading = re.match(r'^(\d+)\.\s+(.{1,110})$', line)
            if heading:
                section = heading[1]
            match = re.match(r'^(AC-\d{3})\.', line)
            if match:
                acceptance = match[1]
        if path.name == SOURCE:
            review_stage = 3 if int(chapter) <= 4 else 4 if int(chapter) <= 6 else 5 if int(chapter) <= 12 else 6
            area = chapter
        else:
            review_stage = {'00': 6, '01': 6, '02': 5, '03': 5, '04': 3, '05': 5,
                            '06': 5, '07': 5, '08': 6, '09': 6, '10': 6, '11': 6}[prefix]
            area = {'00': '24', '01': '18', '02': '10', '03': '8', '04': '4', '05': '12',
                    '06': '7', '07': '8', '08': '15', '09': '17', '10': '19', '11': '10'}[prefix]
            if prefix == '04':
                part = int(section) if section.isdigit() else 1
                review_stage = 3 if part <= 4 else 4 if part in (5, 6) else 5 if part in (7, 9) else 6
                area = {1: '11', 2: '2', 3: '3', 4: '4', 5: '6', 6: '5', 7: '7', 8: '12', 9: '9', 10: '11'}.get(part, '11')
        # Keep list fields atomic; split dense TXT prose into exact source substrings.
        clauses = re.split(r'(?<=[.;])\s+(?=[А-ЯЁA-Z][а-яёa-z]|[А-ЯЁA-Z][a-zA-Z_]+\()', line)
        for quote in clauses:
            if not quote:
                continue
            key = hashlib.sha256(f'{path.name}:{number}:{quote}'.encode()).hexdigest()[:12]
            stages, document, related = AREAS[area]
            if path.name == SOURCE:
                for studio, pair in STUDIO.items():
                    if section == studio or section.startswith(studio + '.'):
                        stages, related = pair
            kind = 'acceptance' if acceptance else 'reference' if area in ('21', '25') else 'source_clause'
            if 'семантическ' in quote.lower() or 'векторн' in quote.lower():
                stages += ';136.1'
            if 'похожих ресурсов' in quote.lower():
                stages += ';136.2'
            if (quote.endswith(':') and len(quote) < 130) or quote.startswith(('Версия', 'Дата:', 'Статус:')):
                kind = 'context'
            row = dict(zip(FIELDS, [''] * len(FIELDS)))
            row.update(requirement_id=f'SRC-{key}', source_file=path.name, source_line=str(number),
                       source_section=section, source_quote=quote, kind=kind, review_stage=str(review_stage),
                       disposition='preserved', current_text=quote, related_requirement_ids=related,
                       implementation_stages=stages, acceptance_ids=acceptance,
                       target_document='docs/' + document, implementation_status='not_implemented', test_status='NOT_RUN')
            yield row


@cache
def review_rules():
    return json.loads((ROOT / 'docs/traceability/review-rules.json').read_text(encoding='utf-8'))


def apply_rules(row: dict) -> None:
    quote, section, file = row['source_quote'], row['source_section'], row['source_file']
    rules = review_rules()
    for rule in rules:
        if rule.get('file') and rule['file'] != file:
            continue
        if rule.get('section') and not (section == rule['section'] or section.startswith(rule['section'] + '/') or section.startswith(rule['section'] + '.')):
            continue
        if rule.get('contains') and not any(word in quote for word in rule['contains']):
            continue
        for name in ('disposition', 'decision_id', 'current_text', 'related_requirement_ids', 'target_document'):
            if name in rule:
                row[name] = rule[name]


def inventory(through: int):
    files = [ROOT / SOURCE, *sorted(ROOT.glob('*.txt'))]
    rows, manifest = [], []
    for path in files:
        extracted = list(units(path))
        for row in extracted:
            if int(row['review_stage']) <= through:
                apply_rules(row)
                rows.append(row)
        manifest.append({'file': path.name, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
                         'source_units': len(extracted), 'reviewed_units': sum(int(r['review_stage']) <= through for r in extracted)})
    destination = ROOT / 'docs/traceability'
    with (destination / 'requirements.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    (destination / 'sources.json').write_text(json.dumps({'through_stage': through, 'sources': manifest,
        'missing_sources': ['Отдельный первичный файл правок руководителя: среди имеющихся файлов не найден']}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'through_stage': through, 'source_clauses': len(rows),
                     'by_review_stage': {str(n): sum(r['review_stage'] == str(n) for r in rows) for n in range(3, through + 1)}}, ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--through', type=int, choices=(3, 4, 5, 6), required=True)
    inventory(parser.parse_args().through)
