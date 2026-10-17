"""Regression tests for rejecting false progress and inconsistent planning artifacts."""
import copy
import json
from pathlib import Path
import tempfile
import unittest

from build_implementation_plan import render
from check_implementation_plan import check, check_markdown_links, validate_plan, validate_status


def plan():
    return {'schema_version': 1, 'stages': [{
        'id': 1, 'group': 'Foundation', 'title': 'Existing workspace',
        'depends_on': [], 'files': ['package.json'],
        'work': 'Use the existing workspace.', 'verification': 'Run the existing checks.',
        'references': 'Stage 1',
    }]}


def progress(state='planned', evidence=None):
    return {'schema_version': 1, 'stages': [{
        'id': 1, 'status': state, 'blockers': [], 'evidence': evidence or [],
    }]}


REPORT = '''# Этап 1 — существующий workspace
Дата: 17 октября 2026 года. Статус: **verified**
## Исходное состояние
Использован существующий проект.
## Изменённые файлы
package.json
## Фактические проверки
Команда: проверка; ожидаемое: успех; фактическое: PASS.
## Демонстрация
Команда запуска.
## Ограничения
Продуктовая приёмка не выполнялась.
Следующий этап: 2.
'''


class PlanValidationTests(unittest.TestCase):
    def setUp(self):
        self.fixture_base = Path(__file__).resolve().parents[2] / 'artifacts/stage-2/tests'
        self.fixture_base.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=self.fixture_base)
        self.root = Path(self.temp.name).resolve()
        self.assertTrue(self.root.is_relative_to(self.fixture_base.resolve()))
        self.addCleanup(self.cleanup_fixture)

    def cleanup_fixture(self):
        # Verify the absolute target before TemporaryDirectory's recursive cleanup.
        if not self.root.is_relative_to(self.fixture_base.resolve()):
            raise ValueError('Fixture cleanup target escaped the test directory')
        self.temp.cleanup()

    def write(self, path, content):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding='utf-8')
        return target

    def test_duplicate_id_rejected(self):
        data = plan()
        data['stages'].append(copy.deepcopy(data['stages'][0]))
        self.assertTrue(any('duplicate stage ID' in error for error in validate_plan(data)))

    def test_missing_dependency_rejected(self):
        data = plan()
        data['stages'][0]['depends_on'] = [999]
        self.assertTrue(any('unknown dependency' in error for error in validate_plan(data)))

    def test_dependency_cycle_rejected(self):
        data = plan()
        other = copy.deepcopy(data['stages'][0])
        other.update(id='1.1', depends_on=[1])
        data['stages'][0]['depends_on'] = ['1.1']
        data['stages'].append(other)
        self.assertTrue(any('cycle' in error for error in validate_plan(data)))

    def test_substage_does_not_require_renumbering(self):
        data = plan()
        other = copy.deepcopy(data['stages'][0])
        other.update(id='1.1', depends_on=[1])
        data['stages'].append(other)
        self.assertEqual(validate_plan(data), [])

    def test_missing_required_card_field_rejected(self):
        data = plan()
        del data['stages'][0]['verification']
        self.assertTrue(any('missing verification' in error for error in validate_plan(data)))

    def test_verified_without_report_rejected(self):
        errors = validate_status(plan(), progress('verified'), self.root)
        self.assertTrue(any('requires evidence report' in error for error in errors))

    def test_real_report_fields_required(self):
        self.write('reviews/implementation/1.md', '# Этап 1 — просто обещание\n')
        errors = validate_status(plan(), progress('verified', ['reviews/implementation/1.md']), self.root)
        self.assertTrue(any('checks section missing' in error for error in errors))
        self.assertTrue(any('no actual PASS' in error for error in errors))

    def test_existing_valid_report_accepted(self):
        self.write('reviews/implementation/1.md', REPORT)
        self.assertEqual(validate_status(plan(), progress('verified', ['reviews/implementation/1.md']), self.root), [])

    def test_started_stage_requires_verified_dependency(self):
        data = plan()
        other = copy.deepcopy(data['stages'][0])
        other.update(id=2, depends_on=[1])
        data['stages'].append(other)
        state = progress()
        state['stages'].append({'id': 2, 'status': 'in_progress', 'blockers': [], 'evidence': []})
        self.assertTrue(any('dependency 1 is not verified' in error for error in validate_status(data, state, self.root)))

    def test_unknown_status_and_unexplained_block_rejected(self):
        self.assertTrue(any('unknown status' in error for error in validate_status(plan(), progress('done'), self.root)))
        self.assertTrue(any('requires a reason' in error for error in validate_status(plan(), progress('blocked'), self.root)))
        self.assertTrue(any('unknown status' in error for error in validate_status(plan(), progress([]), self.root)))

    def test_evidence_cannot_escape_workspace(self):
        errors = validate_status(plan(), progress('planned', ['../outside.md']), self.root)
        self.assertTrue(any('unsafe' in error for error in errors))

    def test_links_and_anchors_checked_but_code_examples_ignored(self):
        target = self.write('target.md', '# Target\n<a id="explicit"></a>\n')
        page = self.write('README.md', '[good](target.md#explicit)\n```text\n[example](future.md)\n```\n')
        self.assertEqual(check_markdown_links(page, self.root), [])
        page.write_text('[bad](target.md#absent)\n[missing](missing.md)', encoding='utf-8')
        errors = check_markdown_links(page, self.root)
        self.assertEqual(len(errors), 2)
        self.assertTrue(target.is_file())

    def fixture(self):
        self.write('README.md', '# Fixture\n')
        self.write('docs/19_Техническая_спецификация.md', '# Specification\n')
        self.write('docs/20_Файловая_структура.md', '# Structure\n')
        self.write('docs/implementation/plan.json', json.dumps(plan()))
        self.write('docs/implementation/status.json', json.dumps(progress()))
        self.write('docs/21_Пошаговая_реализация.md', render(plan()['stages']))

    def test_full_check_is_read_only_and_detects_stale_render(self):
        self.fixture()
        status = self.root / 'docs/implementation/status.json'
        before = status.read_bytes()
        self.assertEqual(check(self.root), [])
        self.assertEqual(status.read_bytes(), before)
        self.write('docs/21_Пошаговая_реализация.md', '# Old plan\n')
        self.assertTrue(any('is stale' in error for error in check(self.root)))

    def test_invalid_json_returns_validation_error(self):
        self.fixture()
        self.write('docs/implementation/status.json', '{broken')
        self.assertTrue(any('Cannot validate' in error for error in check(self.root)))


if __name__ == '__main__':
    unittest.main()
