"""Bounded in-memory quarantine for portable packages; never extract to a filesystem."""
import base64
import hashlib
import io
import json
import re
import stat
import unicodedata
import zipfile
import uuid

LIMIT = 16 * 1024 * 1024
SECTIONS = ['canon', 'works', 'revisions', 'dependencies', 'profiles', 'rights', 'assets']


def safe_path(name):
    if not isinstance(name, str) or len(name) > 200 or name != unicodedata.normalize('NFC', name):
        raise ValueError('PACKAGE_PATH')
    if not re.fullmatch(r'[A-Za-z0-9_./-]+', name) or '\\' in name or ':' in name:
        raise ValueError('PACKAGE_PATH')
    parts = name.split('/')
    if any(p in ('', '.', '..') or p.endswith(('.', ' ')) or re.fullmatch(r'(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?', p, re.I) for p in parts):
        raise ValueError('PACKAGE_PATH')
    return name


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('PACKAGE_DUPLICATE_JSON_KEY')
        result[key] = value
    return result


def inspect(data):
    if not data or len(data) > LIMIT:
        raise ValueError('PACKAGE_SIZE')
    files = {}
    names = set()
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if not 3 <= len(entries) <= 500 or sum(e.file_size for e in entries) > LIMIT:
            raise ValueError('PACKAGE_LIMIT')
        for e in entries:
            name = safe_path(e.filename)
            if name.casefold() in names or e.is_dir() or e.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) or e.flag_bits & 1 or stat.S_ISLNK(e.external_attr >> 16) or (e.external_attr >> 16) & 0o170000 not in (0, stat.S_IFREG):
                raise ValueError('PACKAGE_ENTRY')
            if e.file_size > LIMIT or e.file_size > max(1, e.compress_size) * 100:
                raise ValueError('PACKAGE_BOMB')
            names.add(name.casefold())
            files[name] = archive.read(e)
    manifest = json.loads(files['manifest.json'], object_pairs_hook=unique_object)
    if set(manifest) != {'schemaVersion', 'project', 'sections', 'files', 'exclusions'}:
        raise ValueError('PACKAGE_SCHEMA')
    project = manifest['project']
    if not isinstance(project, dict) or set(project) != {'id', 'name', 'rightsHolder'}:
        raise ValueError('PACKAGE_PROJECT')
    uuid.UUID(project['id'])
    holder = project['rightsHolder']
    if not isinstance(project['name'], str) or not 1 <= len(project['name'].strip()) <= 200 or not isinstance(holder, dict) or set(holder) != {'kind', 'name'} or holder['kind'] not in ('person', 'organization') or not isinstance(holder['name'], str) or not 1 <= len(holder['name'].strip()) <= 300:
        raise ValueError('PACKAGE_PROJECT')
    if manifest.get('schemaVersion') != 'vega-portability-2' or set(manifest.get('sections', {})) != set(SECTIONS):
        raise ValueError('PACKAGE_SCHEMA')
    if not isinstance(manifest.get('exclusions'), list) or not isinstance(manifest.get('files'), list) or not manifest['files']:
        raise ValueError('PACKAGE_MANIFEST')
    expected = {'manifest.json', 'signature.json'}
    for entry in manifest['files']:
        if not isinstance(entry, dict) or set(entry) != {'path', 'size', 'sha256'} or type(entry['size']) is not int or not isinstance(entry['sha256'], str) or not re.fullmatch('[a-f0-9]{64}', entry['sha256']):
            raise ValueError('PACKAGE_FILE_SCHEMA')
        path = safe_path(entry['path'])
        if not re.fullmatch(r'(data/[a-z_]+\.json|assets/[a-f0-9]{64}\.bin)', path):
            raise ValueError('PACKAGE_FILE_PATH')
        if path in expected or path not in files or entry['size'] != len(files[path]) or entry['sha256'] != hashlib.sha256(files[path]).hexdigest():
            raise ValueError('PACKAGE_HASH')
        expected.add(path)
    if expected != set(files):
        raise ValueError('PACKAGE_FILES')
    assigned = set()
    for section in SECTIONS:
        spec = manifest['sections'][section]
        if not isinstance(spec, dict) or set(spec) != {'count', 'paths'} or type(spec['count']) is not int or spec['count'] < 0 or not isinstance(spec['paths'], list):
            raise ValueError('PACKAGE_SECTION')
        count = 0
        for path in spec['paths']:
            if path not in expected or not path.startswith('data/') or path in assigned:
                raise ValueError('PACKAGE_SECTION')
            assigned.add(path)
            rows = json.loads(files[path], object_pairs_hook=unique_object)
            if not isinstance(rows, list) or len(rows) > 10000:
                raise ValueError('PACKAGE_ROWS')
            count += len(rows)
        if count != spec['count']:
            raise ValueError('PACKAGE_COUNT')
    if assigned != {p for p in files if p.startswith('data/')} or any(not isinstance(e, dict) or set(e) != {'scope', 'reason'} or not all(isinstance(v, str) and v.strip() for v in e.values()) for e in manifest['exclusions']):
        raise ValueError('PACKAGE_SECTION_COVERAGE')
    return dict(manifest=manifest, files={k: base64.b64encode(v).decode('ascii') for k, v in files.items()},
                primaryDataChanged=False, quarantine='memory', aiCalls=0)


def build(files):
    if not isinstance(files, dict) or not files:
        raise ValueError('PACKAGE_FILES')
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_STORED) as archive:
        for path, encoded in sorted(files.items()):
            safe_path(path)
            data = base64.b64decode(encoded, validate=True)
            archive.writestr(path, data)
    data = out.getvalue()
    inspect(data)
    return base64.b64encode(data).decode('ascii')
