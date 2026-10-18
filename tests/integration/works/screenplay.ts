import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  screenplayBlock,
  screenplayBlockTypes,
  parseScreenplay,
  serializeScreenplay,
  exportScreenplayText,
  type ScreenplayDocument,
} from '../../../packages/domain/dist/screenplay/index.js';
import { toProseMirror, fromProseMirror } from '../../../packages/editor/dist/index.js';
export function screenplayCorpus() {
  const doc: ScreenplayDocument = {
    schemaVersion: 1,
    type: 'doc',
    content: screenplayBlockTypes
      .filter((t) => t !== 'dialogue_group')
      .map((t) => screenplayBlock(t, t === 'hidden_note' ? 'PRIVATE NOTE' : 'Сцена العربية ' + t)),
  };
  for (const [i, extension] of ['V.O.', 'O.S.', "CONT'D"].entries()) {
    const block = screenplayBlock('dialogue', 'Variant ' + i);
    block.attrs!.extension = extension;
    doc.content.push(block);
  }
  const hidden = screenplayBlock('action', 'HIDDEN ACTION');
  hidden.attrs!.hidden = true;
  doc.content.push(hidden);
  const corpus = JSON.parse(readFileSync('tests/fixtures/story/universe.json', 'utf8')) as {
    scenes: { id: string; number: string; text: string }[];
  };
  for (const scene of corpus.scenes) {
    const heading = screenplayBlock('scene_heading', 'SCENE ' + scene.number);
    heading.attrs!.id = scene.id;
    doc.content.push(heading, screenplayBlock('action', scene.text));
  }
  return doc;
}
export function verifyScreenplay() {
  const original = screenplayCorpus();
  assert.deepEqual(parseScreenplay(serializeScreenplay(original)), original);
  assert.deepEqual(fromProseMirror(toProseMirror(original)), original);
  const text = exportScreenplayText(original);
  assert.ok(!text.includes('PRIVATE NOTE'));
  assert.ok(!text.includes('HIDDEN ACTION'));
  for (const ext of ['V.O.', 'O.S.', "CONT'D"]) assert.ok(text.includes(ext));
  assert.ok(serializeScreenplay(original).includes('PRIVATE NOTE'));
  return original;
}
