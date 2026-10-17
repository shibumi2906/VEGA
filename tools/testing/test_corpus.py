import json
from pathlib import Path
import tempfile
import shutil
import unittest
import uuid
import xml.etree.ElementTree as ET
from build_corpus import ROOT, corpus, check, stable_id


class CorpusTests(unittest.TestCase):
    def test_story_references_and_duration(self):
        data = json.loads(corpus()['tests/fixtures/story/universe.json'])
        self.assertEqual(len(data['characters']), 5)
        self.assertEqual(len(data['scenes']), 12)
        ids = set()
        for kind in ['characters', 'locations', 'scenes', 'shots']:
            for item in data[kind]:
                self.assertEqual(str(uuid.UUID(item['id'])), item['id'])
                self.assertNotIn(item['id'], ids)
                ids.add(item['id'])
        locations = {x['id'] for x in data['locations']}
        characters = {x['id'] for x in data['characters']}
        for scene in data['scenes']:
            self.assertIn(scene['location_id'], locations)
            self.assertTrue(set(scene['character_ids']) <= characters)
            self.assertEqual(sum(x['duration_ms'] for x in data['shots'] if x['scene_id'] == scene['id']), scene['duration_ms'])
        self.assertEqual(sum(x['duration_ms'] for x in data['shots']), 90000)

    def test_language_and_case_coverage(self):
        files = corpus()
        strings = json.loads(files['tests/fixtures/languages/strings.json'])['strings']
        self.assertEqual({x['language'] for x in strings}, set('en de fr es pt tr id ar zh ja th vi ko hi it ru sw ha am'.split()))
        self.assertEqual(next(x for x in strings if x['language'] == 'ar')['direction'], 'rtl')
        cases = json.loads(files['tests/fixtures/story/cases.json'])['cases']
        self.assertEqual({x['polarity'] for x in cases}, {'positive', 'negative'})
        self.assertTrue(all(x['expected'] for x in cases))
        for path, data in files.items():
            if path.endswith('.svg'):
                root = ET.fromstring(data)
                self.assertTrue(all(x.tag.rsplit('}', 1)[-1] in {'svg', 'title', 'path', 'circle'} for x in root.iter()))
                self.assertNotIn(b'href', data)

    def test_corruption_missing_reference_and_manifest_are_detected(self):
        base = ROOT/'artifacts/stage-10'
        base.mkdir(parents=True, exist_ok=True)
        root = Path(tempfile.mkdtemp(dir=base)).resolve()
        try:
            for path, data in corpus().items():
                (root/path).parent.mkdir(parents=True, exist_ok=True)
                (root/path).write_bytes(data)
            self.assertEqual(check(root), 8)
            target = root/'tests/fixtures/story/universe.json'
            original = target.read_bytes()
            changed = json.loads(original)
            changed['scenes'][0]['location_id'] = stable_id('missing-location')
            target.write_text(json.dumps(changed), encoding='utf-8')
            with self.assertRaises(ValueError):
                check(root)
            target.write_bytes(original)
            target.unlink()
            with self.assertRaises(ValueError):
                check(root)
        finally:
            if root.parent != base.resolve():
                raise ValueError('Unsafe cleanup path')
            shutil.rmtree(root)


if __name__ == '__main__':
    unittest.main()
