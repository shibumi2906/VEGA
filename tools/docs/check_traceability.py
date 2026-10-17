"""Check lossless source inventory and its explicit links; no product PASS inferred."""
import csv
import hashlib
import json
from pathlib import Path
import re

from trace_inventory import ROOT, SOURCE, apply_rules, units


def check():
    folder = ROOT / 'docs/traceability'
    manifest = json.loads((folder / 'sources.json').read_text(encoding='utf-8'))
    through = manifest['through_stage']
    rows = list(csv.DictReader((folder / 'requirements.csv').open(encoding='utf-8', newline='')))
    expected = []
    for entry in manifest['sources']:
        path = ROOT / entry['file']
        assert hashlib.sha256(path.read_bytes()).hexdigest() == entry['sha256'], f'Source changed: {path.name}'
        for row in units(path):
            if int(row['review_stage']) <= through:
                apply_rules(row)
                expected.append(row)
    assert rows == expected, 'Inventory is incomplete or stale; regenerate and review changes'
    assert len({row['requirement_id'] for row in rows}) == len(rows), 'Duplicate SRC ID'
    known_ids = set(re.findall(r'\*\*([A-Z]+-\d{3})\.', (ROOT / 'docs/02_Требования_и_приемка.md').read_text(encoding='utf-8')))
    stages = {str(s['id']) for s in json.loads((ROOT / 'docs/implementation/plan.json').read_text(encoding='utf-8'))['stages']}
    text_cache = {}
    for row in rows:
        file = row['source_file']
        if file not in text_cache:
            text_cache[file] = (ROOT / file).read_text(encoding='utf-8-sig').splitlines()
        assert row['source_quote'] in text_cache[file][int(row['source_line']) - 1], row['requirement_id']
        assert row['disposition'] in {'preserved', 'changed_by_decision', 'open_product_decision', 'schedule_replaced'}
        if row['disposition'] != 'preserved':
            assert row['decision_id'] and row['current_text'], row['requirement_id']
        assert row['current_text'] and (ROOT / row['target_document']).is_file(), row['requirement_id']
        assert set(filter(None, row['related_requirement_ids'].split(';'))) <= known_ids, row['requirement_id']
        assert set(row['implementation_stages'].split(';')) <= stages, row['requirement_id']
        assert row['implementation_status'] == 'not_implemented' and row['test_status'] == 'NOT_RUN'
    if through == 6:
        assert all(x['source_units'] == x['reviewed_units'] for x in manifest['sources'])
        original = [r for r in rows if r['source_file'] == SOURCE]
        covered = {int(r['source_section'].split('/')[0].split('.')[0]) for r in original if r['source_section'] != 'preamble'}
        assert covered == set(range(27)), 'Missing original section'
        acceptance = list(csv.DictReader((folder / 'acceptance.csv').open(encoding='utf-8', newline='')))
        assert len(acceptance) == 67 and len({r['acceptance_id'] for r in acceptance}) == 67
        assert {f'AC-{n:03}' for n in range(1, 51)} <= {r['acceptance_id'] for r in acceptance}
        assert all(r['setup'] and r['action'] and r['expected'] and r['product_test_status'] == 'NOT_RUN' for r in acceptance)
        audit = list(csv.DictReader((folder / 'audit.csv').open(encoding='utf-8', newline='')))
        assert {r['audit_id'] for r in audit} == {f'R-{n:02}' for n in range(1, 33)}
        operations = list(csv.DictReader((ROOT / 'docs/contracts/operation-catalog.csv').open(encoding='utf-8', newline='')))
        assert len({(r['method'], r['path']) for r in operations}) == len(operations)
        assert len(operations) > 57 and all(r['implementation_status'] == 'not_implemented' for r in operations)
    return {'through_stage': through, 'source_files': len(manifest['sources']), 'source_clauses': len(rows),
            'changed_clauses': sum(r['disposition'] != 'preserved' for r in rows)}


if __name__ == '__main__':
    print('PASS: ' + json.dumps(check(), ensure_ascii=False))
