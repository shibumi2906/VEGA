import hashlib
import importlib.util
import io
import json
from pathlib import Path
import unittest
import zipfile

spec = importlib.util.spec_from_file_location('portable_package', Path(__file__).parents[2] / 'apps/converter/vega_converter/imports/package.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class PackageSecurity(unittest.TestCase):
    def package(self, name='data/works.json', mutate=None, extra=None):
        data = b'[]'
        manifest = dict(schemaVersion='vega-portability-2', project=dict(id='00000000-0000-4000-8000-000000000001', name='test', rightsHolder=dict(kind='person', name='test')),
                        sections={s: dict(count=0, paths=[name] if s == 'works' else []) for s in module.SECTIONS},
                        files=[dict(path=name, size=len(data), sha256=hashlib.sha256(data).hexdigest())], exclusions=[])
        if mutate:
            mutate(manifest)
        out = io.BytesIO()
        with zipfile.ZipFile(out, 'w') as z:
            z.writestr('manifest.json', json.dumps(manifest))
            z.writestr('signature.json', '{}')
            z.writestr(name, data)
            if extra:
                z.writestr(extra, b'x')
        return out.getvalue()

    def test_valid_quarantine(self):
        result = module.inspect(self.package())
        self.assertFalse(result['primaryDataChanged'])
        self.assertEqual(result['aiCalls'], 0)

    def test_paths(self):
        for name in ['../escape', '/absolute', 'C:/drive', '//server/share', r'a\b', 'data/../works.json', 'data/CON.txt', 'data/a./works.json']:
            with self.subTest(name=name), self.assertRaises((ValueError, KeyError)):
                module.inspect(self.package(name))

    def test_hash_schema_counts_files(self):
        mutations = [lambda m: m.update(schemaVersion='unknown'), lambda m: m.update(files=[]),
                     lambda m: m['files'][0].update(sha256='0' * 64), lambda m: m['sections']['works'].update(count=1),
                     lambda m: m['sections'].pop('rights')]
        for mutate in mutations:
            with self.subTest(mutate=mutate), self.assertRaises(ValueError):
                module.inspect(self.package(mutate=mutate))
        with self.assertRaises(ValueError):
            module.inspect(self.package(extra='data/WORKS.json'))

    def test_symlink_bomb(self):
        for symlink in [True, False]:
            out = io.BytesIO()
            with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED) as z:
                z.writestr('manifest.json', '{}')
                z.writestr('signature.json', '{}')
                info = zipfile.ZipInfo('data/works.json')
                if symlink:
                    info.create_system = 3
                    info.external_attr = 0o120777 << 16
                    z.writestr(info, b'outside')
                else:
                    z.writestr('data/works.json', b'0' * 200000)
            with self.assertRaises(ValueError):
                module.inspect(out.getvalue())


if __name__ == '__main__':
    unittest.main()
