import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'apps' / 'converter'))
from vega_converter.imports import ocr


class OcrQuotedTextTest(unittest.TestCase):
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
