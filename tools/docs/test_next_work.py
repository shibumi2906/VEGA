import unittest

from next_work import dependency_report


class DependencyReportTests(unittest.TestCase):
    def test_blocked_root_never_becomes_available(self):
        plan = {'stages': [
            {'id': 1, 'title': 'Основание', 'depends_on': []},
            {'id': 2, 'title': 'Внешнее решение', 'depends_on': [1]},
            {'id': '3.1', 'title': 'Подготовка', 'depends_on': [2]},
            {'id': 4, 'title': 'Продолжение', 'depends_on': ['3.1', 2]},
            {'id': 5, 'title': 'Независимая работа', 'depends_on': [1]},
        ]}
        status = {'stages': [
            {'id': 1, 'status': 'verified'},
            {'id': 2, 'status': 'blocked', 'blockers': ['Нужен API']},
            {'id': '3.1', 'status': 'planned'},
            {'id': 4, 'status': 'planned'},
            {'id': 5, 'status': 'planned'},
        ]}
        report = dependency_report(plan, status)
        self.assertEqual(report['available'], [5])
        self.assertTrue(report['stages'][0]['dependenciesSatisfied'])
        self.assertFalse(report['stages'][0]['available'])
        self.assertEqual(report['stages'][2]['rootBlockers'], [
            {'id': 2, 'status': 'blocked', 'blockers': ['Нужен API']}])
        status['stages'][1]['status'] = 'accepted'
        self.assertEqual(dependency_report(plan, status)['available'], ['3.1', 5])
        status['stages'][1]['status'] = 'implemented'
        self.assertEqual(dependency_report(plan, status)['available'], [2, 5])
