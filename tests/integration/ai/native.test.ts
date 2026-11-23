import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nativeFields,
  patchNative,
  creativeWireInput,
  creativeDefaults,
} from '../../../packages/domain/dist/index.js';

test('native patches preserve graph references, conditions and unrelated text', () => {
  const document = {
    title: 'Маяк',
    nodes: [{ id: 'stable', text: 'До', condition: 'coins>2', x: 20 }],
    edges: [{ from: 'stable', to: 'exit', label: 'Идти', effects: ['coins-=1'] }],
  };
  assert.deepEqual(
    nativeFields('narrative', document).map((f) => f.path),
    ['/title', '/nodes/0/text', '/edges/0/label'],
  );
  const next = patchNative(
    'narrative',
    document,
    [{ path: '/nodes/0/text', text: 'После' }],
    ['/nodes/0/text'],
  );
  assert.deepEqual(next, { ...document, nodes: [{ ...document.nodes[0], text: 'После' }] });
  assert.equal(document.nodes[0]!.text, 'До');
  for (const path of [
    '/nodes/0/id',
    '/nodes/0/condition',
    '/nodes/0/x',
    '/__proto__/text',
    '/edges/0/from',
  ]) {
    assert.throws(
      () => patchNative('narrative', document, [{ path, text: 'Повреждение' }]),
      /PATCH_INVALID/,
    );
  }
  assert.throws(
    () =>
      patchNative('narrative', document, [{ path: '/title', text: 'Другой' }], ['/nodes/0/text']),
    /PATCH_INVALID/,
  );
  assert.throws(
    () =>
      patchNative('narrative', document, [
        { path: '/title', text: 'A' },
        { path: '/title', text: 'B' },
      ]),
    /PATCH_INVALID/,
  );
});

test('native layout preserves page macros and excludes locked masters', () => {
  const document = {
    title: 'Книга',
    masters: [{ name: 'Основной', header: 'Страница {page} из {pages}', footer: '' }],
    spreads: [{ locked: false }],
  };
  assert.throws(
    () => patchNative('layout', document, [{ path: '/masters/0/header', text: 'Без номера' }]),
    /TOKEN_CHANGED/,
  );
  assert.doesNotThrow(() =>
    patchNative('layout', document, [{ path: '/masters/0/header', text: '{page} / {pages}' }]),
  );
  document.spreads[0]!.locked = true;
  assert.deepEqual(
    nativeFields('layout', document).map((f) => f.path),
    ['/title'],
  );
});

test('provider wire excludes full native document and unselected teacher answers', () => {
  const input = {
    ...creativeDefaults,
    topic: 'Объяснение',
    formats: ['education' as const],
    context: {
      version: 1 as const,
      hash: 'hash',
      rulesVersion: '1',
      rules: [],
      entries: [],
      native: {
        ref: { kind: 'teacher' as const, id: 'id' },
        familyKey: 'family',
        hash: 'source',
        document: { secret: 'PRIVATE_UNSELECTED' },
        fields: [{ path: '/answers/0/explanation', text: 'Выбранное', label: 'Объяснение' }],
        feedback: 'Уточнить',
      },
    },
  };
  const wire = creativeWireInput(input);
  assert.equal(wire.context!.native!.document, null);
  assert.doesNotMatch(JSON.stringify(wire), /PRIVATE_UNSELECTED/);
  assert.deepEqual(wire.context!.native!.fields, input.context.native.fields);
  assert.deepEqual(input.context.native.document, { secret: 'PRIVATE_UNSELECTED' });
});
