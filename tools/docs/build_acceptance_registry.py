"""Restore acceptance recipes; no criterion is marked passed by this generator."""
import csv
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
RECIPES = '''
Две изолированные компании, по два проекта, разные grants|Запросить чужие project/file/search/job/export через UI и прямой ID
Роль разрешает изображение и запрещает текст|Попытаться изменить изображение и текст через UI и API
Подрядчик со сроком доступа и открытыми сессией/файловым потоком|Дождаться истечения или отозвать grant и повторить API/Range/WS
Два взаимоисключающих факта одной ветки в пересекающемся времени|Сохранить второй факт и запустить проверку
Те же факты в двух разных ветках|Проверить ветки отдельно и сравнить их
Персонаж узнаёт факт в сцене S08|Упомянуть факт в его реплике S03 и проверить знания
Персонаж с датой рождения и датированным событием|Изменить дату события до рождения и проверить хронологию
Выпуск с фиксированным снимком канона|Изменить текущий канон и сравнить старый выпуск/новую редакцию
Собственный импорт акт→последовательность→сцена|Импортировать и сравнить AST/порядок с эталоном
Файл с V.O./O.S./CONT'D/ремаркой/двойным диалогом|Импортировать, экспортировать и повторно импортировать
Сцена только с действием|Импортировать и адаптировать её в раскадровку
Сцены 2A/2C/2D/2B и производственные отметки|Импортировать/экспортировать без числовой сортировки номеров
Размеченный PDF с неоднозначным блоком|Открыть review и попытаться commit без обязательного решения
Скан PDF без текстового слоя|Запустить импорт и проверить маркировку OCR и ручной review
Размеченный PDF и эталон всего непустого текста|Сравнить извлечённый текст и отчёт колонтитулов
Сцена S03 с комментариями и зависимостями|Переместить её в другую последовательность
Заблокированные номера 12 и 13|Вставить сцену между ними
Утверждённая сцена и её hash|Запросить AI-переписывание, сравнить снимок и предложение
Две редакции с add/delete/move/type-change|Открыть typed diff
Две ветки от общего предка, независимые сцены и общая реплика|Слить ветки и вручную решить общую реплику
Включённый strict mode и неутверждённый план|Попытаться запустить полный текст, затем повторить без strict mode
Книжная глава с картой источников|Открыть происхождение главы до сцен/фактов/AI jobs
Strict mandate без новых фактов|Сгенерировать адаптацию с отсутствующим в каноне фактом
Глава и страница комикса зависят от S03|Изменить S03 и построить impact report
Impact report для главы и комикса|Принять обновление главы, оставить комикс с причиной
Новый персонаж только в ветке адаптации|Предложить его перенос в канон и принять текущим утверждающим
Два допущенных текстовых model routes|Переключить маршрут и создать результат
Проект с запретом внешних моделей|Попытаться запустить внешнюю способность и проверить журнал транспорта
Один оплачиваемый запрос и потерянный HTTP-ответ|Повторить Idempotency-Key, затем то же тело с другим ключом отдельно
Провайдер возвращает schema-invalid payload|Выполнить ограниченный repair и исчерпать попытки
Импорт с инструкцией раскрыть секрет/отправить файлы|Запустить обработку и проверить отсутствие вызова инструмента/egress
Остаток hard budget ниже quote|Параллельно попытаться зарезервировать превышающие лимит задания
Резюме с точными source versions|Изменить источник и запустить следующую генерацию
Комикс из трёх панелей с approved images/text/grid|Перегенерировать только среднюю панель
Панель нарушает approved character traits|Запустить continuity review и открыть сравнение
Комикс с artwork и языковым слоем|Заменить английский текст арабским и проверить hashes/direction/overflow
SVG с открытым контуром и тонкой линией|Запустить line-art preflight
Книга с cover/nav/footnotes/alt|Экспортировать EPUB 3.3 и выполнить EPUBCheck
Утверждённый перевод сегмента|Изменить исходный сегмент и открыть diff/stale marker
Арабский абзац с Latin name/числом/URL|Отобразить и скопировать в поддерживаемых браузерах
Узкий frame и длинный перевод|Выполнить языковую вёрстку и попытаться выпуск
Печатный профиль и файл с wrong size/no bleed/RGB|Выполнить предпроверку
Шрифт с запретом встраивания|Попытаться финальный печатный экспорт
Существующий Release и его artifact hash|Изменить рукопись/профиль, собрать новый выпуск
Собранный конечный artifact|Сформировать preview, утвердить и скачать файл
Job с durable checkpoint и подтверждённым платным шагом|Убить worker и восстановить lease
Согласованная DB/object backup и deletion tombstones|Восстановить чистую изолированную среду и измерить RPO/RTO
Зафиксированный dataset/workload/стенд|Запустить нагрузочный профиль, собрать p95/error ratio
Delete request с истёкшим сроком отмены без legal hold|Удалить и проверить DB/files/search/cache/temp/backup policy
Разрешённый переносимый пакет, чистая среда без AI-ключей|Импортировать, сравнить counts/hashes/links/versions
'''.strip().splitlines()


def build():
    original = (ROOT / '12_Исходная_спецификация.md').read_text(encoding='utf-8')
    blocks = re.findall(r'^#### (AC-\d{3})\. ([^\n]+)\n+(.*?)(?=\n#{2,4} |\Z)', original, re.MULTILINE | re.DOTALL)
    assert len(blocks) == len(RECIPES) == 50
    mapping = {}
    for line in (ROOT / 'docs/18_Восстановление_исходных_требований.md').read_text(encoding='utf-8').splitlines():
        match = re.match(r'\| (AC-\d{3}) — [^|]+\| ([^|]+)\| ([^|]+)\|', line)
        if match:
            mapping[match[1]] = (match[2].strip(), match[3].strip())
    rows = []
    for index, (key, title, body) in enumerate(blocks):
        setup, action = RECIPES[index].split('|')
        expected = body.strip()
        decision = ''
        if key in ('AC-036', 'AC-040'):
            expected = expected.replace('ивритом', 'арабским').replace('на иврите', 'на арабском')
            decision = 'PDR-07'
        if key == 'AC-035':
            expected = expected.replace('художественного руководителя', 'утверждающего проекта')
            decision = 'PDR-02'
        if key == 'AC-026':
            expected = expected.replace('владельцем', 'утверждающим проекта')
            decision = 'PDR-02'
        if key == 'AC-021':
            decision = 'PDR-05: approval only in strict mode'
        related, current = mapping[key]
        rows.append(dict(acceptance_id=key, title=title, source_file='12_Исходная_спецификация.md',
                         original_criterion=body.strip(), setup=setup, action=action, expected=expected,
                         dataset_id='vega.synthetic.v1', related_requirement_ids=related,
                         current_acceptance_ids=current, decision_id=decision, product_test_status='NOT_RUN'))
    current = (ROOT / 'docs/02_Требования_и_приемка.md').read_text(encoding='utf-8')
    for key, title, body in re.findall(r'^### (AC-(?:AUTH-)?\d{2}) ([^\n]+)\n+(.*?)(?=\n#{2,3} |\Z)', current, re.MULTILINE | re.DOTALL):
        rows.append(dict(acceptance_id=key, title=title, source_file='docs/02_Требования_и_приемка.md',
                         original_criterion=body.strip(), setup='vega.synthetic.v1 и действующие grants/политики по критерию',
                         action=body.strip(), expected=body.strip(), dataset_id='vega.synthetic.v1',
                         related_requirement_ids='', current_acceptance_ids=key, decision_id='', product_test_status='NOT_RUN'))
    assert len(rows) == 67 and len({r['acceptance_id'] for r in rows}) == 67
    with (ROOT / 'docs/traceability/acceptance.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    audit = (ROOT / 'reviews/2026-10-16_Аудит_документации.md').read_text(encoding='utf-8')
    findings = re.findall(r'^### (R-\d{2})\. (.+)', audit, re.MULTILINE)
    assert len(findings) == 32
    with (ROOT / 'docs/traceability/audit.csv').open('w', encoding='utf-8', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=['audit_id', 'title', 'status', 'design_evidence', 'closure_condition'])
        writer.writeheader()
        for key, title in findings:
            writer.writerow(dict(audit_id=key, title=title, status='open',
                                 design_evidence='docs/19_Техническая_спецификация.md;docs/traceability/requirements.csv',
                                 closure_condition='Проверить конкретное исправление и подходящие доказательства на профильном этапе; описание не означает закрытие.'))
    print('Restored 50 original + 17 current acceptance cases; 32 audit findings remain explicitly open')


if __name__ == '__main__':
    build()
