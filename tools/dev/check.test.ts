import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
test('quality runner propagates nonzero status and never runs subsequent checks', () => {
  const result = spawnSync(
    process.execPath,
    ['node_modules/tsx/dist/cli.mjs', 'tools/dev/check.ts', '--probe-failure'],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 },
  );
  assert.equal(result.status, 7);
  assert.ok(!result.stdout.includes('UNREACHABLE_AFTER_FAILURE'));
  assert.ok(result.stderr.includes('intentional failing child'));
});
