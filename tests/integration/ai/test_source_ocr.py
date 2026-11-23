import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'apps' / 'converter'))
from vega_converter.imports import ocr


class OcrQuotedTextTest(unittest.TestCase):
    def test_sparse_fallback_recovers_title_from_decorative_page(self):
        header = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n'
        modes = []
        def run(command, **_kwargs):
            if '--version' in command:
                return SimpleNamespace(stdout='tesseract 5.3.0')
            if 'tsv' not in command:
                return SimpleNamespace(stdout='')
            mode = command[command.index('--psm') + 1]
            modes.append(mode)
            text = 'Паттерны' if mode == '11' else '<\\'
            return SimpleNamespace(stdout=header + '5\t1\t1\t1\t1\t1\t10\t10\t50\t20\t96\t' + text + '\n')
        with patch.object(ocr, 'reader', return_value=SimpleNamespace(pages=[None])), patch.object(ocr.subprocess, 'run', side_effect=run), patch.object(Path, 'read_bytes', return_value=b'synthetic-model'):
            result = ocr.parse(b'synthetic', adaptive_layout=True)
        self.assertEqual(modes, ['3', '6', '11'])
        self.assertEqual(result['sourceText'], 'Паттерны\n')
        self.assertEqual(result['blocks'][0]['extensions']['ocrParagraph'], ['1', '1'])

    def test_uniform_layout_recovers_paragraph_missed_by_automatic_segmentation(self):
        header = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n'
        paragraph = 'Мир приближается к своему концу, гномы вынуждены покинуть насиженные места.'
        def run(command, **_kwargs):
            if '--version' in command:
                return SimpleNamespace(stdout='tesseract 5.3.0')
            if 'tsv' not in command:
                return SimpleNamespace(stdout='')
            mode = command[command.index('--psm') + 1]
            text = paragraph if mode == '6' else '<\\'
            return SimpleNamespace(stdout=header + '5\t1\t1\t1\t1\t1\t10\t10\t50\t20\t96\t' + text + '\n')
        with patch.object(ocr, 'reader', return_value=SimpleNamespace(pages=[None])), patch.object(ocr.subprocess, 'run', side_effect=run), patch.object(Path, 'read_bytes', return_value=b'synthetic-model'):
            result = ocr.parse(b'synthetic', adaptive_layout=True)
        self.assertEqual(result['sourceText'], paragraph + '\n')

    def test_quotes_are_text_not_csv_quoting(self):
        header = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n'
        tsv = header + '5\t1\t1\t1\t1\t1\t10\t10\t50\t20\t95\t"Лирия\n' + '5\t1\t1\t1\t1\t2\t70\t10\t80\t20\t95\tтигрица"\n'

        def run(command, **_kwargs):
            return SimpleNamespace(stdout='tesseract 5.3.0' if '--version' in command else tsv if 'tsv' in command else '')

        with patch.object(ocr, 'reader', return_value=SimpleNamespace(pages=[None])), patch.object(ocr.subprocess, 'run', side_effect=run), patch.object(Path, 'read_bytes', return_value=b'synthetic-model'):
            result = ocr.parse(b'synthetic')
        self.assertEqual(result['sourceText'], '"Лирия тигрица"\n')
        self.assertNotIn('\t', result['sourceText'])
        self.assertEqual(len(result['blocks']), 1)


if __name__ == '__main__':
    unittest.main()
