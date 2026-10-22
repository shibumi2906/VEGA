import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as id } from 'node:crypto';
import {
  replaceLanguage,
  validateComic,
  letteringIssues,
  contentHash,
  canonicalJson,
  type ComicDocument,
} from '../../packages/domain/src/index.js';
export function comicFixture(): ComicDocument {
  return {
    schemaVersion: 1,
    title: 'Lettering',
    format: 'comic',
    direction: 'ltr',
    series: { id: id(), title: 'S' },
    issues: [
      {
        id: id(),
        title: 'I',
        chapters: [
          {
            id: id(),
            title: 'C',
            pages: [
              {
                id: id(),
                width: 210,
                height: 297,
                safe: 10,
                panels: [{ id: id(), x: 10, y: 10, width: 190, height: 277, order: 0, notes: '' }],
              },
            ],
            chunks: [],
            spreads: [],
          },
        ],
      },
    ],
    imageLayers: [],
  };
}
test('101: translation and explicit RTL preserve artwork and panel geometry; issues and unsafe paths', () => {
  const d = comicFixture(),
    panel = d.issues[0]!.chapters[0]!.pages[0]!.panels[0]!;
  const layer = {
    id: id(),
    language: 'ar',
    direction: 'rtl' as const,
    adaptation: 'explicit-rtl' as const,
    objects: [
      {
        id: id(),
        panelId: panel.id,
        kind: 'thought' as const,
        text: 'مرحبا',
        x: 5,
        y: 5,
        width: 90,
        height: 30,
        fontSize: 4,
        order: 0,
        path: 'M 0 0 L 90 0 L 90 30 Z',
      },
    ],
  };
  const n = replaceLanguage(d, layer);
  validateComic(n);
  assert.equal(
    contentHash(canonicalJson(n.imageLayers)),
    contentHash(canonicalJson(d.imageLayers)),
  );
  assert.deepEqual(n.issues, d.issues);
  assert.equal(d.languageLayers, undefined);
  const bad = structuredClone(layer);
  bad.objects[0]!.text = 'long '.repeat(2000);
  assert.ok(letteringIssues(replaceLanguage(d, bad)).some((i) => i.code === 'TEXT_OVERFLOW'));
  bad.objects[0]!.path = 'M0 0 <script/>';
  assert.throws(() => replaceLanguage(d, bad), /UNSAFE/);
  assert.throws(
    () => replaceLanguage(d, { ...layer, adaptation: 'original' }),
    /LANGUAGE_LAYER_INVALID/,
  );
  const overlap = structuredClone(layer);
  overlap.objects.push({ ...overlap.objects[0]!, id: id(), order: 1 });
  assert.ok(
    letteringIssues(replaceLanguage(d, overlap)).some((i) => i.code === 'LETTERING_OVERLAP'),
  );
});
