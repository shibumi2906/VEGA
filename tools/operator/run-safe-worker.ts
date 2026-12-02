import { serverMail } from '../server/mail.js';
import {
  Webhooks,
  Distribution,
  Search,
  Releases,
  Layouts,
} from '../../packages/application/dist/index.js';
import { Education, EducationGeneration } from '../../packages/application/dist/index.js';
import { Coloring, ColoringGeneration } from '../../packages/application/dist/index.js';
import { ChromeStudioRenderer } from '../../apps/worker/src/adapters/studio-export.js';
import { GeminiImages } from '../../apps/worker/src/adapters/gemini-image.js';
import { ComicExports, Comics } from '../../packages/application/dist/index.js';
import { S3Storage } from '../../packages/platform/src/index.js';
import { localEnvironment } from '../dev/services.mjs';
import { ChromeBookRenderer } from '../../apps/worker/src/adapters/book-export.js';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { serverIdentityConfig, serverSecrets, serverStorage } from '../server/config.js';
import { randomUUID } from 'node:crypto';
import { Pool, Argon2PasswordHasher } from '../../packages/persistence/src/index.js';
import {
  Jobs,
  Localization,
  TranslationJobs,
  Works,
  ScreenplayExports,
  AiService,
  Events,
  ImpactAnalysis,
  AdaptationMappings,
  Adaptations,
  DirectorGeneration,
  Director,
  DirectorExports,
  Books,
  BookExports,
  VisualGeneration,
  AiCredentials,
  VisualBibles,
  Assets,
  Rights,
  GenerationBatches,
  JobRecovery,
  Projects,
  IdentityService,
  LocalSmtpMail,
  identityDefaults,
  type Actor,
} from '../../packages/application/dist/index.js';
import {
  handleSafeJob,
  handleExport,
  handleAi,
  handleDirector,
  handleOutbox,
} from '../../apps/worker/dist/index.js';
import { FakeProvider } from '../../apps/worker/src/adapters/fake-provider.js';
import { configuration } from '../database/config.js';
import { ChromeDirectorRenderer } from '../../apps/worker/src/adapters/director-export.js';
import { ChromeExportRenderer } from '../../apps/worker/src/adapters/chrome-export.js';
export interface WorkerOptions {
  organization?: string;
  user?: string;
  limit?: string;
  'webhook-project'?: string;
}
export async function runSafeWorker(values: WorkerOptions) {
  const serverMode = process.env.VEGA_SERVER === '1';
  const secrets = serverMode ? serverSecrets() : undefined;
  const storage = () =>
    serverMode
      ? serverStorage()
      : new S3Storage(
          'http://127.0.0.1:19000',
          'vega-assets',
          'vega_local',
          localEnvironment().VEGA_OBJECT_PASSWORD!,
        );
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(values.organization ?? '') || !uuid.test(values.user ?? ''))
    throw new Error('Provide real --organization and --user UUIDs for on-behalf execution');
  if (values['webhook-project'] && !uuid.test(values['webhook-project']))
    throw new Error('webhook-project must be a project UUID');
  const limit = Number(values.limit ?? '10');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('limit must be 1..100');
  const pool = new Pool(configuration('vega_dev', 'app')),
    authPool = new Pool(configuration('vega_dev', 'identity'));
  try {
    const user = (
      await authPool.query<{ security_version: number; role: 'admin' | 'member' }>(
        "SELECT u.security_version,m.role FROM users u JOIN memberships m ON m.organization_id=u.organization_id AND m.user_id=u.id WHERE u.id=$1 AND u.organization_id=$2 AND u.state='active' AND m.state='active'",
        [values.user, values.organization],
      )
    ).rows[0];
    if (!user) throw new Error('Active real user/membership required');
    const identity = new IdentityService(
      authPool,
      new Argon2PasswordHasher(),
      serverMode ? serverMail() : new LocalSmtpMail(),
      {
        ...identityDefaults,
        mfaEncryptionKey: readFileSync('var/dev/mfa-key', 'utf8'),
        csrfSecret: readFileSync('var/dev/csrf-secret', 'utf8'),
        publicOrigin: 'https://127.0.0.1:3443',
        ...(serverMode ? serverIdentityConfig() : {}),
      },
    );
    // Trusted operator CLI on behalf of the named real user; it does not fabricate an authenticated session.
    const actor: Actor = {
      organizationId: values.organization!,
      userId: values.user!,
      sessionId: '',
      securityVersion: user.security_version,
      role: user.role,
    };
    const jobs = new Jobs(new Projects(pool, identity)),
      recovery = new JobRecovery(jobs),
      workerId = randomUUID();
    await recovery.recoverExpired(actor);
    const batchAi = new AiService(new Works(pool, identity));
    const pending = serverMode
      ? { rows: [] }
      : await batchAi.works.projects.run(actor, (c) =>
          c.query(
            "SELECT b.screenplay_job_id FROM generation_batches b JOIN jobs j ON j.id=b.screenplay_job_id LEFT JOIN generation_batch_children ch ON ch.batch_id=b.id WHERE j.state='completed' AND b.formats ? 'director' AND ch.batch_id IS NULL",
          ),
        );
    for (const b of pending.rows)
      await new GenerationBatches(batchAi).advance(actor, b.screenplay_job_id);
    let processed = 0;
    for (; processed < limit; processed++) {
      const job = await jobs.claim(actor, workerId);
      if (!job) break;
      const supported = [
        'screenplay.export',
        'director.export',
        'book.export',
        'studio.export',
        'release.build',
        'visual.generate',
        'safe.checksum',
      ].includes(job.kind);
      const lease = { id: job.id, workerId, token: job.fencing_token };
      let heartbeatPending = Promise.resolve();
      const heartbeat = serverMode
        ? setInterval(() => {
            heartbeatPending = heartbeatPending.then(async () => {
              try {
                await jobs.heartbeat(actor, lease);
              } catch {
                /* Handler may have completed or changed state. */
              }
            });
          }, 10000)
        : undefined;
      try {
        if (serverMode && !supported) {
          await recovery.fail(actor, lease, 'schema');
          console.error(
            JSON.stringify({ event: 'unsupported_server_job', id: job.id, kind: job.kind }),
          );
          continue;
        }
        if (job.kind === 'distribution.send') {
          const rights = new Rights(new Assets(batchAi.works.projects, storage()));
          await new Distribution(new Releases(new Layouts(rights))).execute(actor, {
            id: job.id,
            workerId: job.lease_owner!,
            token: job.fencing_token,
          });
        } else if (job.kind === 'release.build') {
          const rights = new Rights(new Assets(batchAi.works.projects, storage()));
          await new Releases(new Layouts(rights)).execute(actor, {
            id: job.id,
            workerId: job.lease_owner!,
            token: job.fencing_token,
          });
        } else if (job.kind === 'localization.translate') {
          try {
            await new TranslationJobs(new Localization(batchAi.works), batchAi).execute(actor, {
              id: job.id,
              workerId: job.lease_owner!,
              token: job.fencing_token,
            });
          } catch (error) {
            await recovery.fail(
              actor,
              { id: job.id, workerId: job.lease_owner!, token: job.fencing_token },
              'schema',
            );
            console.error(
              JSON.stringify({
                id: job.id,
                state: 'failed',
                error: error instanceof Error ? error.message : String(error),
              }),
            );
            continue;
          }
        } else if (['education.learner.generate', 'education.key.generate'].includes(job.kind)) {
          const rights = new Rights(new Assets(batchAi.works.projects, storage()));
          await new EducationGeneration(new Education(rights), batchAi).execute(actor, {
            id: job.id,
            workerId: job.lease_owner!,
            token: job.fencing_token,
          });
        } else if (job.kind === 'coloring.generate') {
          const rights = new Rights(new Assets(batchAi.works.projects, storage()));
          await new ColoringGeneration(
            new Coloring(rights),
            new VisualGeneration(batchAi, new VisualBibles(rights)),
          ).execute(actor, { id: job.id, workerId: job.lease_owner!, token: job.fencing_token });
        } else if (job.kind === 'studio.export') {
          const uploads = new Assets(batchAi.works.projects, storage());
          await new ComicExports(
            new Comics(new VisualBibles(new Rights(uploads))),
            new ChromeStudioRenderer(),
          ).execute(actor, { id: job.id, workerId: job.lease_owner!, token: job.fencing_token });
        } else if (job.kind === 'visual.generate') {
          const uploads = new Assets(batchAi.works.projects, storage());
          await new VisualGeneration(
            batchAi,
            new VisualBibles(new Rights(uploads)),
            undefined,
            undefined,
            new AiCredentials(
              batchAi.works.projects,
              secrets?.aiCredentialEncryptionKey ??
                readFileSync('var/dev/ai-credential-key', 'utf8'),
              'gemini',
            ),
            (key) => new GeminiImages(key),
          ).execute(actor, {
            id: job.id,
            workerId: job.lease_owner!,
            token: job.fencing_token,
          });
        } else if (job.kind === 'book.export')
          await new BookExports(
            new Books(new Works(pool, identity)),
            new ChromeBookRenderer(),
          ).execute(actor, { id: job.id, workerId: job.lease_owner!, token: job.fencing_token });
        else if (job.kind === 'director.export')
          await new DirectorExports(
            new Director(new Works(pool, identity)),
            new ChromeDirectorRenderer(),
          ).execute(actor, { id: job.id, workerId: job.lease_owner!, token: job.fencing_token });
        else if (job.kind === 'screenplay.export')
          await handleExport(
            new ScreenplayExports(new Works(pool, identity), new ChromeExportRenderer()),
            actor,
            job,
          );
        else if (job.kind === 'safe.checksum') await handleSafeJob(jobs, actor, job);
        else if (job.kind === 'ai.generate') {
          const ai = new AiService(new Works(pool, identity));
          await handleAi(ai, new FakeProvider(), actor, job);
          await new GenerationBatches(ai).advance(actor, job.id);
        } else if (job.kind === 'director.generate')
          await handleDirector(
            new DirectorGeneration(new AiService(new Works(pool, identity))),
            actor,
            job,
          );
        else throw new Error('No handler for job kind: ' + job.kind);
        console.log(JSON.stringify({ id: job.id, state: (await jobs.get(actor, job.id)).state }));
      } catch (error) {
        if (serverMode) {
          const state = (await jobs.get(actor, job.id)).state;
          if (state === 'cancel_requested') await recovery.settleCancel(actor, job.id);
          else if (state === 'running')
            await recovery.fail(
              actor,
              lease,
              job.kind === 'visual.generate' ? 'unknown_external' : 'transient',
            );
          console.error(JSON.stringify({ event: 'job_failed', id: job.id, kind: job.kind }));
          continue;
        }
        if ((await jobs.get(actor, job.id)).state === 'cancel_requested')
          await recovery.settleCancel(actor, job.id);
        else {
          if (
            [
              'studio.export',
              'release.build',
              'distribution.send',
              'coloring.generate',
              'education.learner.generate',
              'education.key.generate',
            ].includes(job.kind)
          )
            await recovery.fail(
              actor,
              { id: job.id, workerId: job.lease_owner!, token: job.fencing_token },
              'schema',
            );
          throw error;
        }
      } finally {
        if (heartbeat) clearInterval(heartbeat);
        await heartbeatPending;
      }
    }
    await handleOutbox(
      new Events(pool),
      actor,
      new ImpactAnalysis(new AdaptationMappings(new Adaptations(new Works(pool, identity)))),
    );
    await new Search(batchAi.works).consume(actor);
    if (values['webhook-project']) {
      const webhooks = new Webhooks(
        new Distribution(
          new Releases(new Layouts(new Rights(new Assets(batchAi.works.projects, storage())))),
        ),
      );
      for (let i = 0; i < limit; i++) {
        const result = await webhooks.dispatchOne(actor, values['webhook-project']);
        if (!result) break;
        console.log(JSON.stringify({ webhook: result }));
      }
    }
    if (processed || !serverMode) console.log(JSON.stringify({ processed, workerId }));
    return processed;
  } finally {
    await pool.end();
    await authPool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      organization: { type: 'string' },
      user: { type: 'string' },
      limit: { type: 'string', default: '10' },
      'webhook-project': { type: 'string' },
    },
  });
  await runSafeWorker(values);
}
