import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  DirectorTiming,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { directorTiming } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { directorFixture } from './model.js';
export async function verifyDirectorTiming(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await directorFixture(pool, identity, actor),
    d = structuredClone(f.document),
    second = structuredClone(d.scenes[0]!.shots[0]!);
  second.id = randomUUID();
  second.sound.forEach((s) => (s.id = randomUUID()));
  second.startMs = 5000;
  d.scenes[0]!.shots.push(second);
  assert.equal(directorTiming(d).computedMs, 10000);
  assert.equal(directorTiming(d).issues.length, 0);
  second.startMs = 6000;
  assert.equal(directorTiming(d).issues[0]!.code, 'gap');
  second.startMs = 4000;
  assert.equal(directorTiming(d).issues[0]!.code, 'overlap');
  second.overlapMs = 1000;
  d.transitionProfile = 'overlap';
  assert.equal(directorTiming(d).issues.length, 0);
  assert.equal(directorTiming(d).computedMs, 9000);
  second.durationMs = 0;
  assert.throws(() => directorTiming(d), /TIME_INVALID/);
  second.durationMs = -1;
  assert.throws(() => directorTiming(d), /TIME_INVALID/);
  second.durationMs = 5000;
  const saved = await f.director.save(actor, f.scope, d, 0);
  await f.director.approve(actor, f.scope, saved.id, 1);
  const timing = await new DirectorTiming(f.director).calculate(actor, f.scope, saved.id);
  assert.equal(timing.targetMs, 10000);
  assert.equal(timing.computedMs, 9000);
  d.targetMs = 20000;
  await f.director.save(actor, f.scope, d, 2);
  assert.equal((await f.director.get(actor, f.scope, saved.id)).document.targetMs, 10000);
}
