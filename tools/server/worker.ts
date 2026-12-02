import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from '../../packages/persistence/src/index.js';
import { configuration } from '../database/config.js';
import { runSafeWorker } from '../operator/run-safe-worker.js';
import { serverConfig, serverSecrets } from './config.js';
import { serverMail } from './mail.js';

if (process.env.VEGA_SERVER !== '1') throw new Error('Worker requires VEGA_SERVER=1');
serverConfig();
serverSecrets();
serverMail(); // Validate the selected transport before starting the polling loop.
const pool = new Pool(configuration('vega_dev', 'identity'));
const stop = new AbortController();
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => stop.abort());
try {
  while (!stop.signal.aborted) {
    try {
      // A tiny invited team: process as real active users, retaining all project/ACL checks.
      const users = await pool.query<{ organization_id: string; id: string }>(
        "SELECT u.organization_id,u.id FROM users u JOIN memberships m ON m.organization_id=u.organization_id AND m.user_id=u.id WHERE u.state='active' AND m.state='active' ORDER BY u.id",
      );
      for (const user of users.rows) {
        if (stop.signal.aborted) break;
        try {
          await runSafeWorker({ organization: user.organization_id, user: user.id, limit: '1' });
        } catch {
          // One user's revoked permission or damaged job must not starve the other user.
          console.error(JSON.stringify({ event: 'worker_user_cycle_failed', userId: user.id }));
        }
      }
    } catch {
      console.error(JSON.stringify({ event: 'worker_cycle_failed' }));
    }
    await delay(3000, undefined, { signal: stop.signal }).catch(() => {});
  }
} finally {
  await pool.end();
}
