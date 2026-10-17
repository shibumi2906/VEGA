"""Read-only validation of VEGA's existing plan, progress, reports and local links."""
from __future__ import annotations

import json
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit

from build_implementation_plan import ROOT, render

STATES = {'planned', 'in_progress', 'blocked', 'implemented', 'verified', 'accepted'}
COMPLETE = {'verified', 'accepted'}
FIELDS = ('group', 'title', 'work', 'verification', 'references')


def stage_id(value: object) -> str | None:
    if type(value) is int and value > 0:
        return str(value)
    if isinstance(value, str) and re.fullmatch(r'[1-9]\d*\.[1-9]\d*', value):
        return value
    return None


def validate_plan(plan: object) -> list[str]:
    errors = []
    if not isinstance(plan, dict) or plan.get('schema_version') != 1:
        return ['plan: expected schema_version 1 object']
    stages = plan.get('stages')
    if not isinstance(stages, list) or not stages:
        return ['plan: stages must be a non-empty array']
    indexed = {}
    for position, stage in enumerate(stages, 1):
        if not isinstance(stage, dict):
            errors.append(f'plan row {position}: expected object')
            continue
        key = stage_id(stage.get('id'))
        if key is None:
            errors.append(f'plan row {position}: invalid stage ID')
            continue
        if key in indexed:
            errors.append(f'plan: duplicate stage ID {key}')
        indexed[key] = stage
        for field in FIELDS:
            if not isinstance(stage.get(field), str) or not stage[field].strip():
                errors.append(f'stage {key}: missing {field}')
        if not isinstance(stage.get('files'), list) or not stage['files'] or any(
            not isinstance(path, str) or not path.strip() for path in stage['files']
        ):
            errors.append(f'stage {key}: files must be a non-empty string array')
        deps = stage.get('depends_on')
        if not isinstance(deps, list) or any(stage_id(dep) is None for dep in deps):
            errors.append(f'stage {key}: invalid depends_on array')
    graph = {}
    for key, stage in indexed.items():
        deps = stage.get('depends_on')
        graph[key] = []
        if not isinstance(deps, list):
            continue
        for dep in deps:
            target = stage_id(dep)
            if target is None:
                continue
            if target not in indexed:
                errors.append(f'stage {key}: unknown dependency {target}')
            elif target in graph[key]:
                errors.append(f'stage {key}: duplicate dependency {target}')
            else:
                graph[key].append(target)
    visiting, visited = set(), set()

    def visit(key: str) -> None:
        if key in visiting:
            errors.append(f'plan: dependency cycle at stage {key}')
            return
        if key in visited:
            return
        visiting.add(key)
        for target in graph.get(key, []):
            visit(target)
        visiting.remove(key)
        visited.add(key)

    for key in indexed:
        visit(key)
    return errors


def local_file(root: Path, value: object) -> Path | None:
    if not isinstance(value, str) or not value.strip() or '\\' in value:
        return None
    if urlsplit(value).scheme or Path(value).is_absolute():
        return None
    candidate = (root / value).resolve()
    return candidate if candidate.is_relative_to(root.resolve()) else None


def validate_report(path: Path, key: str, state: str) -> list[str]:
    errors = []
    text = path.read_text(encoding='utf-8')
    if not re.search(rf'^# Этап {re.escape(key)}\s+[—–-]', text, re.MULTILINE):
        errors.append(f'stage {key}: report title does not identify the stage')
    plain = text.replace('**', '')
    if not re.search(r'Дата:\s*\S+', plain):
        errors.append(f'stage {key}: report date missing')
    if not re.search(rf'Статус:\s*{state}\b', plain):
        errors.append(f'stage {key}: report status does not match {state}')
    for label, pattern in {
        'initial state': r'^## (Исходное состояние|Требования и исходное состояние)',
        'changed files': r'^## Измен[её]нные',
        'checks': r'^## (Фактические проверки|Проверки)',
        'demonstration': r'^## (Демонстрация|Результат и команда демонстрации)',
        'limitations': r'^## Ограничения',
        'next step': r'^Следующ(ий|ая)',
    }.items():
        if not re.search(pattern, plain, re.MULTILINE):
            errors.append(f'stage {key}: report {label} section missing')
    if not re.search(r'\bPASS\b', plain):
        errors.append(f'stage {key}: report has no actual PASS result')
    return errors


def validate_status(plan: dict, status: object, root: Path) -> list[str]:
    if not isinstance(status, dict) or status.get('schema_version') != 1:
        return ['status: expected schema_version 1 object']
    rows = status.get('stages')
    if not isinstance(rows, list):
        return ['status: stages must be an array']
    expected = {str(stage['id']): stage for stage in plan['stages']}
    indexed, errors = {}, []
    for row in rows:
        if not isinstance(row, dict) or stage_id(row.get('id')) is None:
            errors.append('status: invalid stage row/ID')
            continue
        key = str(row['id'])
        if key in indexed:
            errors.append(f'status: duplicate stage ID {key}')
        indexed[key] = row
        if key not in expected:
            errors.append(f'status: unknown stage ID {key}')
        state = row.get('status')
        if not isinstance(state, str) or state not in STATES:
            errors.append(f'stage {key}: unknown status {state!r}')
            state = ''
        blockers, evidence = row.get('blockers'), row.get('evidence')
        for name, values in [('blockers', blockers), ('evidence', evidence)]:
            if not isinstance(values, list) or any(not isinstance(v, str) or not v.strip() for v in values):
                errors.append(f'stage {key}: {name} must be a string array')
        if state == 'blocked' and not blockers:
            errors.append(f'stage {key}: blocked requires a reason')
        if state in COMPLETE and blockers:
            errors.append(f'stage {key}: completed stage still has blockers')
        if not isinstance(evidence, list):
            continue
        for item in evidence:
            path = local_file(root, item)
            if path is None or not path.is_file():
                errors.append(f'stage {key}: evidence file missing/unsafe: {item!r}')
        if state in COMPLETE:
            report_ref = f'reviews/implementation/{key}.md'
            if report_ref not in evidence:
                errors.append(f'stage {key}: {state} requires evidence report {report_ref}')
            report = root / report_ref
            if report.is_file():
                errors.extend(validate_report(report, key, state))
    for key in expected.keys() - indexed.keys():
        errors.append(f'status: missing stage ID {key}')
    for key, row in indexed.items():
        if key in expected and isinstance(row.get('status'), str) and row['status'] in COMPLETE | {'in_progress', 'implemented'}:
            for dep in expected[key]['depends_on']:
                if indexed.get(str(dep), {}).get('status') not in COMPLETE:
                    errors.append(f'stage {key}: dependency {dep} is not verified/accepted')
    return errors


def check_markdown_links(path: Path, root: Path) -> list[str]:
    text = path.read_text(encoding='utf-8')
    errors = []
    if '\ufffd' in text:
        errors.append(f'{path.relative_to(root)}: replacement character in UTF-8')
    # Planned paths in code examples are not promises that files already exist.
    prose = re.sub(r'^```[^\n]*\n.*?^```\s*$', '', text, flags=re.MULTILINE | re.DOTALL)
    prose = re.sub(r'`[^`\n]*`', '', prose)
    for target in re.findall(r'(?<!!)\[[^\]]+\]\(([^)]+)\)', prose):
        parts = urlsplit(target.strip('<>'))
        if parts.scheme or parts.netloc:
            continue  # Read-only/offline: never fetch external URLs.
        destination = (path.parent / unquote(parts.path)).resolve() if parts.path else path
        if not destination.is_relative_to(root.resolve()) or not destination.exists():
            errors.append(f'{path.relative_to(root)}: broken/unsafe link {target}')
        elif parts.fragment and destination.suffix == '.md':
            content = destination.read_text(encoding='utf-8')
            anchors = set(re.findall(r'<a\s+id="([^"]+)"', content))
            for heading in re.findall(r'^#{1,6}\s+(.+)$', content, re.MULTILINE):
                anchors.add(re.sub(r'[^\w\- ]', '', heading.lower()).replace(' ', '-'))
            if unquote(parts.fragment) not in anchors:
                errors.append(f'{path.relative_to(root)}: unknown anchor {target}')
    return errors


def check(root: Path = ROOT) -> list[str]:
    errors = []
    try:
        plan = json.loads((root / 'docs/implementation/plan.json').read_text(encoding='utf-8'))
        status = json.loads((root / 'docs/implementation/status.json').read_text(encoding='utf-8'))
        errors.extend(validate_plan(plan))
        if not errors:
            errors.extend(validate_status(plan, status, root))
            generated = root / 'docs/21_Пошаговая_реализация.md'
            if generated.read_text(encoding='utf-8') != render(plan['stages']):
                errors.append('document 21 is stale; run python tools/docs/build_implementation_plan.py')
        files = [root / 'README.md', *sorted((root / 'docs').rglob('*.md')),
                 *sorted((root / 'reviews/implementation').glob('*.md'))]
        for path in files:
            errors.extend(check_markdown_links(path, root))
    except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as error:
        errors.append(f'Cannot validate documentation: {error}')
    return errors


def main() -> int:
    errors = check()
    if errors:
        for error in errors:
            print(f'ERROR: {error}', file=sys.stderr)
        return 1
    print('PASS: plan IDs/dependencies, status/evidence, reports, rendered plan and local Markdown links')
    print('This validates documentation structure, not execution of product checks or user acceptance.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
