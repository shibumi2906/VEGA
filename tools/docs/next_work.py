"""Read-only dependency report; never advances stages or bypasses blockers."""
from __future__ import annotations

import json

from check_implementation_plan import ROOT, COMPLETE, validate_plan, validate_status


def dependency_report(plan: dict, status: dict) -> dict:
    stages = {str(row['id']): row for row in plan['stages']}
    progress = {str(row['id']): row for row in status['stages']}

    def pending(key: str) -> list[str]:
        return [str(dep) for dep in stages[key]['depends_on']
                if progress[str(dep)]['status'] not in COMPLETE]

    def roots(key: str) -> list[str]:
        deps = pending(key)
        if not deps:
            return [key]
        return list(dict.fromkeys(root for dep in deps for root in roots(dep)))

    rows = []
    for key, stage in stages.items():
        state = progress[key]['status']
        if state in COMPLETE:
            continue
        deps = pending(key)
        rows.append({
            'id': stage['id'], 'title': stage['title'], 'status': state,
            'dependenciesSatisfied': not deps,
            'available': state in {'planned', 'in_progress', 'implemented'} and not deps,
            'pendingDependencies': deps,
            'rootBlockers': [
                {'id': stages[root]['id'], 'status': progress[root]['status'],
                 'blockers': progress[root].get('blockers', [])}
                for root in roots(key)
            ],
        })
    return {
        'message': 'Доступность по зависимостям не означает выполнение или приёмку этапа.',
        'available': [row['id'] for row in rows if row['available']],
        'stages': rows,
    }


def main() -> int:
    plan = json.loads((ROOT / 'docs/implementation/plan.json').read_text(encoding='utf-8'))
    status = json.loads((ROOT / 'docs/implementation/status.json').read_text(encoding='utf-8'))
    errors = validate_plan(plan)
    if not errors:
        errors = validate_status(plan, status, ROOT)
    if errors:
        print(json.dumps({'message': 'Некорректный план или журнал этапов.', 'errors': errors},
                         ensure_ascii=False, indent=2))
        return 1
    print(json.dumps(dependency_report(plan, status), ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
