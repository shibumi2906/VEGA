import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'apps' / 'converter'))
from vega_converter.imports import block
from vega_converter.imports.source_normalization import clean_line, normalize_ocr


def line(text, confidence=.96, paragraph=1, page=1):
    return block('action', text, 0, len(text), page=page,
                 confidence=min(.84, confidence),
                 extensions={'wordConfidence': confidence, 'ocrParagraph': [1, paragraph]})


class SourceNormalizationTest(unittest.TestCase):
    def test_artwork_noise_is_excluded_but_names_and_numbers_survive(self):
        text, meta = normalize_ocr([line('ГВЕДРИК', .38), line('Ли', .3, 2),
                                    line('№ 42', .95, 3), line('<\\', .8, 4),
                                    line('и)', .08, 5), line('(|', .86, 6)])
        self.assertEqual(text, 'ГВЕДРИК\n\nЛи\n\n№ 42')
        self.assertEqual(meta['removedLines'], 3)
        self.assertEqual(meta['uncertainLines'], 2)

    def test_paragraphs_join_but_pages_lists_and_explicit_hyphens_do_not(self):
        text, meta = normalize_ocr([line('Он создаёт'), line('предметы из металла.'),
                                   line('Новое событие.', paragraph=2),
                                   line('1. Первый'), line('2. Второй'),
                                   line('северо-'), line('западный'),
                                   line('Другая страница.', page=2)])
        self.assertIn('Он создаёт предметы из металла.', text)
        self.assertIn('северо-\nзападный', text)
        self.assertIn('1. Первый\n\n2. Второй', text)
        self.assertTrue(text.endswith('\n\nДругая страница.'))
        self.assertEqual(meta['joinedLines'], 1)

    def test_whitespace_and_soft_hyphen_cleanup_never_rewrites_words(self):
        self.assertEqual(clean_line('\ufeff Гведрик\u00a0  сказал  ,  «Ли» .'), 'Гведрик сказал, «Ли».')
        text, _ = normalize_ocr([line('предме\u00ad'), line('ты')])
        self.assertEqual(text, 'предметы')

    def test_all_uncertain_content_remains_available_in_fallback(self):
        text, meta = normalize_ocr([line('><', .1)])
        self.assertEqual(text, '><')
        self.assertTrue(meta['rawFallback'])


if __name__ == '__main__':
    unittest.main()
