import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FakeClock, stableId } from './index.js';

test('TypeScript factory reproduces Python-generated identities across the corpus', () => {
  const story = JSON.parse(
    readFileSync(new URL('../../../tests/fixtures/story/universe.json', import.meta.url), 'utf8'),
  ) as {
    scenes: { id: string }[];
    characters: { id: string }[];
  };
  story.scenes.forEach((scene, index) => assert.equal(stableId(`scene/${index + 1}`), scene.id));
  story.characters.forEach((character, index) =>
    assert.equal(stableId(`character/${index + 1}`), character.id),
  );
  assert.notEqual(stableId('project/1'), stableId('scene/1'));
});

test('clock advances deterministically and never leaks a mutable Date', () => {
  const clock = new FakeClock();
  clock.now().setUTCFullYear(2000);
  clock.advance(1000);
  assert.equal(clock.now().toISOString(), '2026-01-01T00:00:01.000Z');
  for (const value of [-1, Infinity, NaN, 0.5]) assert.throws(() => clock.advance(value));
  assert.throws(() => new FakeClock('invalid'));
});
