"""Inspect all DOCX parts and relationships, not only visible text."""
import base64
import io
import json
import pathlib
import sys
import unittest
import xml.etree.ElementTree as ET
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'apps/converter'))
from vega_converter.renders.education import docx, render_html


class EducationOutputTest(unittest.TestCase):
    def setUp(self):
        self.learner = json.loads((ROOT / 'tests/fixtures/studios/education/learner.json').read_text(encoding='utf-8'))
        task = self.learner['tasks'][0]
        task['illustrations'] = [{'assetVersionId': 'original', 'alt': '<original & scene>', 'caption': 'Original image'}]
        self.document = {'kind': 'education-learner', 'content': {'learner': self.learner}, 'resources': [{'versionId': 'original', 'bytes': base64.b64encode((ROOT / 'tests/fixtures/studios/visual/reference.png').read_bytes()).decode('ascii')}]}

    def test_all_parts_and_embedded_image(self):
        secret = 'PRIVATE_ANSWER_111'
        teacher = {**self.document, 'kind': 'education-teacher', 'content': {'learner': self.learner, 'key': {'answers': [{'taskId': self.learner['tasks'][0]['id'], 'answer': secret, 'explanation': 'Teacher only'}]}}}
        for document, is_teacher in [(self.document, False), (teacher, True)]:
            with zipfile.ZipFile(io.BytesIO(docx(document))) as archive:
                parts = archive.namelist()
                self.assertIn('word/media/image1.png', parts)
                self.assertFalse(any('metadata' in name or 'embedding' in name or 'comment' in name for name in parts))
                all_bytes = b''.join(archive.read(name) for name in parts)
                self.assertEqual(secret.encode() in all_bytes, is_teacher)
                for name in parts:
                    if name.endswith(('.xml', '.rels')):
                        element = ET.fromstring(archive.read(name))
                        for relation in element.iter():
                            self.assertNotEqual(relation.attrib.get('TargetMode'), 'External')
                xml = ET.fromstring(archive.read('word/document.xml'))
                extent = next(xml.iter('{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}extent'))
                self.assertEqual(extent.attrib['cx'], extent.attrib['cy'])  # square original retains aspect
            html = render_html(document)
            self.assertIn('&lt;original &amp; scene&gt;', html)
            self.assertEqual(secret in html, is_teacher)
            self.assertNotIn('<script', html)

    def test_learner_rejects_key_in_content(self):
        self.document['content']['key'] = {'answers': []}
        with self.assertRaises(ValueError):
            docx(self.document)
        with self.assertRaises(ValueError):
            render_html(self.document)


if __name__ == '__main__':
    unittest.main()
