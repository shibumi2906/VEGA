import { verifyEducationGeneration } from '../integration/studios/education-generation.js';
import { verifyEducationExports } from '../integration/studios/education-exports.js';
import { verifyStoryboards } from '../integration/storyboard/model.js';
import { verifyStoryboardExports } from '../visual/storyboard/exports.js';
import { verifyMediaSources } from '../integration/media/sources.js';
import { verifyAnimatic } from '../e2e/animatic.spec.js';
import { verifyMediaExports } from '../visual/media/exports.js';
import { verifyMediaProfiles } from '../integration/media/profiles.js';
import { verifyNarrativePersistence } from '../integration/narrative/persistence.js';
import { verifyNarrativeEditor } from '../e2e/narrative.spec.js';
import { verifyNarrativeExports } from '../integration/narrative/exports.js';
import { verifyEducation } from '../integration/studios/education.js';
import { verifyProductExports } from '../integration/studios/product-exports.js';
import { verifyProducts } from '../integration/studios/products.js';
import { verifyColoringExports } from '../integration/studios/coloring-exports.js';
import { verifyColoringGeneration } from '../integration/studios/coloring-generation.js';
import { verifyColoring } from '../integration/studios/coloring.js';
import { jobFixture } from '../recovery/jobs/leases.js';
import { verifyImpactDecisions } from '../integration/impact/decisions.js';
import { verifyScreenFormats } from '../integration/adaptations/screen-formats.js';
import { verifyBooks } from '../integration/books/model.js';
import { verifyBookGeneration } from '../integration/books/generation.js';
import { verifyEpub } from '../visual/books/epub.js';
import { verifyBookExports } from '../visual/books/exports.js';
import { verifyVisualBible } from '../integration/visual/bible.js';
import { verifyImageEdits } from '../e2e/image-edit.spec.js';
import { verifyVisualGeneration } from '../integration/visual/generation.js';
import { verifyGeminiQueue } from '../integration/providers/gemini-queue.js';
test('194: Gemini queue checks scope, costs and ambiguous paid dispatch', async () =>
  verifyGeminiQueue(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
import { verifyComics } from '../integration/comics/layout.js';
import { verifyStageConsistency } from '../integration/works/stage-consistency.js';
import { verifyMerge } from '../integration/works/merge.js';
import { verifyImports } from '../integration/works/imports.js';
import { verifyFountain } from '../integration/works/fountain.js';
import { verifyFdx } from '../integration/works/fdx.js';
import { verifyDocx } from '../integration/works/docx.js';
import { verifyTextImport } from '../integration/works/text-import.js';
import { verifyPdfImport } from '../integration/works/pdf-import.js';
import { verifyOcrImport } from '../integration/works/ocr-import.js';
import { verifyImportReview } from '../e2e/import-review.spec.js';
import { verifyTwentyClients } from '../performance/collaboration/twenty-clients.js';
import { verifyCollaboration } from '../recovery/collaboration/sync.js';
import { verifyOffline } from '../e2e/collaboration.spec.js';
import { verifyBarrier } from '../recovery/collaboration/barrier.js';
import { verifyComments } from '../recovery/collaboration/comments.js';
import { verifyTasks } from '../recovery/collaboration/tasks.js';
import { verifyStructure } from '../e2e/screenplay-structure.spec.js';
import { verifyPagination } from '../e2e/screenplay-pagination.spec.js';
import { verifyProduction } from '../integration/screenplay/production.js';
import { verifyTools } from '../integration/screenplay/tools.js';
import { verifyVersions } from '../e2e/versions.spec.js';
import { verifyScreenplay } from '../integration/works/screenplay.js';
import { verifyScreenplayUI } from '../e2e/screenplay.spec.js';
import { verifyCanonExplorer } from '../e2e/canon-graph.spec.js';
import { verifyCanonUI } from '../e2e/canon.spec.js';
import { verifyCanonSnapshots } from '../integration/canon/snapshots.js';
import { verifyContinuity } from '../integration/canon/continuity.js';
import { verifyCanonVersions } from '../integration/canon/versions.js';
import { verifySeeds } from '../integration/canon/seeds.js';
import { verifyJobCenter } from '../e2e/jobs.spec.js';
import { verifyRecovery } from '../recovery/jobs/recovery.js';
import { verifyLeases } from '../recovery/jobs/leases.js';
import { verifyIdempotency } from '../integration/idempotency/requests.js';
import { verifyEvents } from '../integration/works/events.js';
import { verifyAssetLibrary } from '../e2e/assets.spec.js';
import { verifyRights } from '../integration/works/rights.js';
import { verifyDownloads } from './downloads/gateway.js';
import { verifyScanner } from '../integration/works/scanner.js';
import { verifyUploads } from '../integration/works/uploads.js';
import { S3Storage } from '../../packages/platform/src/index.js';
import { localEnvironment } from '../../tools/dev/services.mjs';
import { verifyDocuments } from '../integration/works/documents.js';
import { verifyLifecycle } from '../integration/works/lifecycle.js';
import { verifyRevisions } from '../integration/works/revisions.js';
import { canonicalJson, contentHash, type SnapshotNode } from '../../packages/domain/dist/index.js';
import { allowed, type Grant, type Principal } from '../../packages/domain/dist/index.js';
import { chromium } from '@playwright/test';
import { totp } from '../../packages/application/src/identity/mfa-crypto.js';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { request as httpsRequest } from 'node:https';
import { before, beforeEach, after, test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  Pool,
  UnitOfWork,
  WorksRepository,
  Argon2PasswordHasher,
} from '../../packages/persistence/src/index.js';
import {
  IdentityService,
  ServiceAccounts,
  AccessService,
  Projects,
  IdentityError,
  identityDefaults,
  LocalSmtpMail,
  type Mail,
  type MailPort,
} from '../../packages/application/dist/index.js';
import { configuration } from '../../tools/database/config.js';
import { migrate } from '../../tools/database/migrate.js';
import { localCertificate } from '../../tools/testing/tls.mjs';
import { createApplication } from '../../apps/api/dist/http/application.js';

const owner = new Pool(configuration('vega_test', 'migrator'));
test('121: approved narrative JSON HTML PDF golden paths protected export', async () =>
  verifyNarrativeExports(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
test('120: narrative forms keyboard manual repair Fake proposal human accept approved isolation', async () =>
  verifyNarrativeEditor(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  ));
test('119: narrative versioned graph same-graph FK immutable revisions CAS', async () =>
  verifyNarrativePersistence(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
  ));
test('117: versioned animation anime K-pop constraints plan rights invariant no real adapter', async () =>
  verifyMediaProfiles(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
test('116: master animatic MP4 VTT SRT manifest frame audio subtitle sync playback', async () =>
  verifyMediaExports(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
test('115: timeline trim reload concurrent users soft lock expiry release admin override', async () => {
  const m = await member();
  await verifyAnimatic(
    pool,
    owner,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    await identity.authenticate(m.session.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  );
});
test('114: sandbox media probe proxy original hash rational frame rate invalid codec', async () =>
  verifyMediaSources(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
test('113: storyboard PDF CSV JSON editable exact numbering time source manifest', async () =>
  verifyStoryboardExports(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));
test('112: storyboard exact shot revisions stale coverage CAS source ACL', async () =>
  verifyStoryboards(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
test('111: education separate exports approval and teacher job ACL', async () =>
  verifyEducationExports(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
test('110: separate learner key jobs leakage rubric checks immutable approved student teacher job ACL', async () =>
  verifyEducationGeneration(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));
test('109: learner teacher DTO separation immutable manual edits goals rubrics artifact ACL', async () =>
  verifyEducation(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));
test('108: production exports masks lineage internal similarity evidence manual review', async () =>
  verifyProductExports(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
test('107: flat product dimensions masks units mockup separate and accessible editor', async () =>
  verifyProducts(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));
test('106: coloring SVG PNG PDF physical sizes rights manifest protected artifacts', async () =>
  verifyColoringExports(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
test('105: line-art jobs approved references profile preflight localized issues budget cancellation', async () =>
  verifyColoringGeneration(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
test('104: safe coloring paths immutable manual versions accessible table', async () =>
  verifyColoring(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));
test('100: comic panels stable IDs split merge grid vertical chunks and approved images', async () =>
  verifyComics(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));
test('99: fake image proposal approved refs mask metadata isolated asset continuity review', async () =>
  verifyVisualGeneration(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));
test('98: image stack masks assets immutable undo reload accessible controls', async () =>
  verifyImageEdits(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));
test('97: visual bible immutable refs style rights blockers and approvals', async () =>
  verifyVisualBible(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));
test('96: async book EPUB DOCX PDF immutable revision and protected export', async () =>
  verifyBookExports(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));
test('95: immutable EPUB book EPUBCheck Arabic notes cover and resources', async () =>
  verifyEpub(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));
test('94: book chapter generation mapping isolated regeneration and stale report', async () =>
  verifyBookGeneration(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));
test('93: book manuscript notes tables reload and exact chapter approval', async () =>
  verifyBooks(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  ));
test('92: screen formats structure mapping chunk jobs and timing', async () =>
  verifyScreenFormats(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));
test('91: selective impact proposals exceptions tasks and canon transfer', async () =>
  verifyImpactDecisions(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));
const pool = new Pool({ ...configuration('vega_test', 'app'), max: 8 });
const authPool = new Pool({ ...configuration('vega_test', 'identity'), max: 8 });
const password = 'Synthetic password only 1820';
const hasher = new Argon2PasswordHasher();
class Catcher implements MailPort {
  messages: Mail[] = [];
  private smtp = new LocalSmtpMail();
  async send(mail: Mail) {
    await this.smtp.send(mail);
    this.messages.push(mail);
  }
  token(to: string, purpose: string): string {
    const message = this.messages.findLast(
      (mail) => mail.to === to && mail.text.includes('/account/' + purpose + '#token='),
    );
    const token = message?.text.match(/#token=([a-f0-9]{64})/)?.[1];
    if (!token) throw new Error('Expected synthetic mail link not found');
    return token;
  }
}
const storage = new S3Storage(
  'http://127.0.0.1:19000',
  'vega-test-assets',
  'vega_local',
  localEnvironment().VEGA_OBJECT_PASSWORD!,
);
const mail = new Catcher();
const config = {
  ...identityDefaults,
  mfaEncryptionKey: randomBytes(32).toString('hex'),
  publicOrigin: 'https://127.0.0.1:3443',
  csrfSecret: randomBytes(32).toString('hex'),
  loginLimit: 100,
  ipLimit: 1000,
  recoveryLimit: 100,
};
let identity: IdentityService,
  operator: IdentityService,
  app: Awaited<ReturnType<typeof createApplication>>,
  base: string;
type Session = { cookie: string; csrf: string; userId: string };
let admin: Session;
let adminRecoveryCodes: string[];
let adminTotpSecret: string;
let adminTotpCounter: number;
const adminEmail = `admin-${randomUUID()}@vega.test`;
type Response = {
  status: number;
  body: string;
  json: Record<string, unknown>;
  headers: import('node:http').IncomingHttpHeaders;
  encrypted: boolean;
};
async function http(
  method: string,
  path: string,
  body?: unknown,
  session?: Session,
  extra: Record<string, string> = {},
  versionHeader = true,
): Promise<Response> {
  return await new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = {
      origin: config.publicOrigin,
      ...(payload
        ? {
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(payload)),
          }
        : {}),
      ...(session ? { cookie: session.cookie, 'x-csrf-token': session.csrf } : {}),
      ...(versionHeader && typeof body === 'object' && body !== null && 'expectedVersion' in body
        ? { 'if-match': `"v${String(body.expectedVersion)}"` }
        : {}),
      ...extra,
    };
    const request = httpsRequest(
      new URL('/v1/identity' + path, base),
      { method, headers, rejectUnauthorized: false },
      (response) => {
        const encrypted = 'encrypted' in response.socket && response.socket.encrypted === true;
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (part: string) => {
          text += part;
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode!,
            body: text,
            json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
            headers: response.headers,
            encrypted,
          }),
        );
      },
    );
    request.setTimeout(10000, () => request.destroy(new Error('Synthetic HTTPS test timed out')));
    request.on('error', reject);
    request.end(payload);
  });
}
async function login(email: string, pass = password): Promise<Session> {
  const result = await http('POST', '/login', {
    email,
    password: pass,
    device: 'Synthetic test browser',
  });
  assert.equal(result.status, 200);
  const cookie = result.headers['set-cookie']?.[0]?.split(';')[0];
  assert.ok(cookie);
  return { cookie, csrf: String(result.json.csrfToken), userId: String(result.json.userId) };
}
async function member(): Promise<{ email: string; session: Session }> {
  const email = `member-${randomUUID()}@vega.test`;
  assert.equal((await http('POST', '/invitations', { email }, admin)).status, 201);
  assert.equal(
    (await http('POST', '/invitations/accept', { token: mail.token(email, 'invite'), password }))
      .status,
    204,
  );
  return { email, session: await login(email) };
}

before(async () => {
  assert.equal((await owner.query('SELECT current_database() AS name')).rows[0].name, 'vega_test');
  await migrate(owner);
  // Only synthetic identity data in the explicitly disposable database; never vega_dev.
  await owner.query('TRUNCATE organizations,identity_rate_limits CASCADE');
  identity = new IdentityService(authPool, hasher, mail, config);
  operator = new IdentityService(owner, hasher, mail, config);
  await storage.initialize();
  app = await createApplication({
    storage,
    identity,
    contentPool: pool,
    https: localCertificate(),
    ready: async () => true,
    webDirectory: 'apps/web/dist',
  });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  config.publicOrigin = new URL(base).origin;
  await operator.bootstrap(adminEmail);
  assert.equal(
    (
      await http('POST', '/invitations/accept', {
        token: mail.token(adminEmail, 'bootstrap'),
        password,
      })
    ).status,
    204,
  );
  admin = await login(adminEmail);
  const enrollment = await http('POST', '/mfa/enroll', { password }, admin);
  assert.equal(enrollment.status, 200);
  adminTotpSecret = String(enrollment.json.secret);
  adminTotpCounter = Math.floor(Date.now() / 30000);
  const confirmation = await http(
    'POST',
    '/mfa/confirm',
    { code: totp(String(enrollment.json.secret), Math.floor(Date.now() / 30000)) },
    admin,
  );
  assert.equal(confirmation.status, 200);
  adminRecoveryCodes = confirmation.json.recoveryCodes as string[];
});
// Long rendering suites must renew the real MFA step-up, just as an operator does.
let nextAdminRecoveryCode = 1; // Code 0 is exercised by the existing browser login test.
beforeEach(async (context) => {
  if (
    /^(184\.2|177-185):/.test(context.name) &&
    Math.floor(Date.now() / 30000) !== adminTotpCounter
  ) {
    adminTotpCounter = Math.floor(Date.now() / 30000);
    assert.equal(
      (
        await http(
          'POST',
          '/mfa/challenge',
          { code: totp(adminTotpSecret, Math.floor(Date.now() / 30000)) },
          admin,
        )
      ).status,
      204,
    );
  }
  if (/^(123|127|129|133-135|136|138-140|141-142|143-144):/.test(context.name)) {
    const code = adminRecoveryCodes[nextAdminRecoveryCode++];
    assert.ok(code);
    assert.equal((await http('POST', '/mfa/challenge', { code }, admin)).status, 204);
  }
});

after(async () => {
  if (app) await app.close();
  await pool.end();
  await authPool.end();
  await owner.end();
});

test('18 bootstrap is one-time, operator-only, audited; no registration route; mail reaches actual catcher', async () => {
  await assert.rejects(
    operator.bootstrap('second-admin@vega.test'),
    (error: unknown) =>
      error instanceof IdentityError && error.code === 'BOOTSTRAP_ALREADY_COMPLETED',
  );
  await assert.rejects(
    identity.bootstrap('forbidden-admin@vega.test'),
    (error: unknown) => error instanceof IdentityError && error.status === 403,
  );
  assert.equal(
    (await http('POST', '/register', { email: 'public@vega.test', password })).status,
    404,
  );
  assert.equal(
    (
      await owner.query(
        "SELECT count(*)::integer AS n FROM identity_private.operator_audit WHERE action='bootstrap_admin_invitation'",
      )
    ).rows[0].n,
    1,
  );
  const result = await fetch('http://127.0.0.1:18025/api/v1/messages?limit=200');
  const messages = (await result.json()) as {
    messages: { Subject: string; To: { Address: string }[] }[];
  };
  assert.ok(
    messages.messages.some(
      (message) =>
        message.Subject === 'VEGA — Первый вход администратора' &&
        message.To.some((to) => to.Address === adminEmail),
    ),
  );
  const row = (
    await owner.query('SELECT token_digest FROM identity_tokens WHERE purpose=$1', ['bootstrap'])
  ).rows[0];
  assert.match(row.token_digest, /^[a-f0-9]{64}$/);
  assert.notEqual(row.token_digest, mail.token(adminEmail, 'bootstrap'));
});
test('18 invitation accepts exactly once under concurrency, verifies email and activates membership', async () => {
  const email = `concurrent-${randomUUID()}@vega.test`;
  assert.equal((await http('POST', '/invitations', { email }, admin)).status, 201);
  const token = mail.token(email, 'invite');
  const responses = await Promise.all([
    http('POST', '/invitations/accept', { token, password }),
    http('POST', '/invitations/accept', { token, password }),
  ]);
  assert.deepEqual(responses.map((x) => x.status).sort(), [204, 410]);
  const user = (
    await authPool.query(
      'SELECT u.state,u.email_verified_at,m.state AS membership_state FROM users u JOIN memberships m ON m.user_id=u.id WHERE u.email_normalized=$1',
      [email],
    )
  ).rows[0];
  assert.equal(user.state, 'active');
  assert.equal(user.membership_state, 'active');
  assert.ok(user.email_verified_at);
  assert.equal((await http('POST', '/invitations/accept', { token, password })).status, 410);
});
test('18 revoked and expired invitations reject; only active admin can invite', async () => {
  const who = await member();
  assert.equal(
    (await http('POST', '/invitations', { email: 'denied@vega.test' }, who.session)).status,
    403,
  );
  for (const expired of [false, true]) {
    const email = `invalid-${randomUUID()}@vega.test`;
    const created = await http('POST', '/invitations', { email }, admin);
    const id = String(created.json.invitationId),
      token = mail.token(email, 'invite');
    if (expired)
      await owner.query(
        "UPDATE identity_tokens SET created_at=now()-interval '2 hours',expires_at=now()-interval '5 minutes' WHERE id=$1",
        [id],
      );
    else assert.equal((await http('DELETE', '/invitations/' + id, undefined, admin)).status, 204);
    assert.equal((await http('POST', '/invitations/accept', { token, password })).status, 410);
  }
});
test('19 real HTTPS flags, neutral login errors, CSRF and Origin enforcement', async () => {
  const who = await member();
  const response = await http('POST', '/login', { email: who.email, password });
  assert.ok(response.encrypted);
  const cookie = response.headers['set-cookie']?.[0] ?? '';
  for (const flag of ['__Host-vega_session=', 'Path=/', 'Secure', 'HttpOnly', 'SameSite=Lax'])
    assert.ok(cookie.includes(flag));
  assert.ok(!cookie.includes('Domain='));
  const wrong = await http('POST', '/login', { email: who.email, password: 'wrong' }),
    unknown = await http('POST', '/login', { email: 'unknown@vega.test', password: 'wrong' });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(
    (wrong.json.error as { code: string }).code,
    (unknown.json.error as { code: string }).code,
  );
  assert.equal(
    (await http('POST', '/logout', {}, who.session, { 'x-csrf-token': 'wrong' })).status,
    403,
  );
  assert.equal(
    (await http('POST', '/logout', {}, who.session, { origin: 'https://evil.vega.test' })).status,
    403,
  );
  assert.equal(
    (await http('POST', '/login', { email: who.email, password }, undefined, { origin: 'null' }))
      .status,
    403,
  );
  assert.equal((await http('GET', '/session', undefined, who.session)).status, 200);
});
test('19 devices, logout, logout-all and block revoke the next request', async () => {
  const who = await member();
  const second = await login(who.email);
  const current = await http('GET', '/session', undefined, who.session);
  const devices = await http('GET', '/sessions', undefined, who.session);
  assert.ok((devices.json.items as unknown[]).length >= 2);
  assert.ok(!devices.body.includes('token_digest'));
  assert.equal(
    (await http('DELETE', '/sessions/' + String(current.json.sessionId), undefined, second)).status,
    204,
  );
  assert.equal((await http('GET', '/session', undefined, who.session)).status, 401);
  const third = await login(who.email);
  assert.equal((await http('POST', '/logout-all', {}, second)).status, 204);
  assert.equal((await http('GET', '/session', undefined, third)).status, 401);
  const fourth = await login(who.email);
  assert.equal((await http('POST', '/users/' + fourth.userId + '/block', {}, admin)).status, 204);
  assert.equal((await http('GET', '/session', undefined, fourth)).status, 401);
  assert.equal((await http('POST', '/login', { email: who.email, password })).status, 401);
  const another = await member();
  assert.equal((await http('POST', '/logout', {}, another.session)).status, 204);
  assert.equal((await http('GET', '/session', undefined, another.session)).status, 401);
});
test('19 idle and absolute expiry reject; account rate limit returns retry-after', async () => {
  const who = await member();
  const second = await login(who.email);
  const id = String((await http('GET', '/session', undefined, who.session)).json.sessionId);
  await owner.query(
    "UPDATE auth_sessions SET last_seen_at=now()-interval '31 minutes' WHERE id=$1",
    [id],
  );
  assert.equal((await http('GET', '/session', undefined, who.session)).status, 401);
  const secondId = String((await http('GET', '/session', undefined, second)).json.sessionId);
  await owner.query(
    "UPDATE auth_sessions SET created_at=now()-interval '13 hours',absolute_expires_at=now()-interval '5 minutes' WHERE id=$1",
    [secondId],
  );
  assert.equal((await http('GET', '/session', undefined, second)).status, 401);
  config.loginLimit = 2;
  const email = `limited-${randomUUID()}@vega.test`;
  try {
    for (let n = 0; n < 3; n++) {
      const result = await http('POST', '/login', { email, password: 'wrong' });
      assert.equal(result.status, n < 2 ? 401 : 429);
      if (n === 2) assert.equal(result.headers['retry-after'], '900');
    }
  } finally {
    config.loginLimit = 100;
  }
});
test('20 reset response does not enumerate accounts; invitation token cannot reset a password', async () => {
  const who = await member();
  const existing = await http('POST', '/password/reset-request', { email: who.email }),
    missing = await http('POST', '/password/reset-request', {
      email: `missing-${randomUUID()}@vega.test`,
    });
  assert.equal(existing.status, 202);
  assert.equal(missing.status, 202);
  assert.deepEqual(existing.json, missing.json);
  const email = `purpose-${randomUUID()}@vega.test`;
  await http('POST', '/invitations', { email }, admin);
  const token = mail.token(email, 'invite');
  assert.equal((await http('POST', '/password/reset', { token, password })).status, 410);
  assert.equal((await http('POST', '/invitations/accept', { token, password })).status, 204);
});
test('20 competing reset consumes once and revokes old sessions; expired token rejects', async () => {
  const who = await member();
  const other = await login(who.email);
  await http('POST', '/password/reset-request', { email: who.email });
  const token = mail.token(who.email, 'reset');
  const next = 'Synthetic replacement password 20';
  const responses = await Promise.all([
    http('POST', '/password/reset', { token, password: next }),
    http('POST', '/password/reset', { token, password: next }),
  ]);
  assert.deepEqual(responses.map((x) => x.status).sort(), [204, 410]);
  assert.equal((await http('GET', '/session', undefined, who.session)).status, 401);
  assert.equal((await http('GET', '/session', undefined, other)).status, 401);
  await login(who.email, next);
  assert.equal((await http('POST', '/password/reset', { token, password: next })).status, 410);
  await http('POST', '/password/reset-request', { email: who.email });
  const expired = mail.token(who.email, 'reset');
  await owner.query(
    "UPDATE identity_tokens SET created_at=now()-interval '2 hours',expires_at=now()-interval '5 minutes' WHERE user_id=$1 AND purpose='reset'",
    [who.session.userId],
  );
  assert.equal(
    (await http('POST', '/password/reset', { token: expired, password: next })).status,
    410,
  );
});
test('20 password change keeps current device, revokes others and sends notice', async () => {
  const who = await member();
  const other = await login(who.email);
  const next = 'Synthetic changed password 20';
  assert.equal(
    (
      await http(
        'POST',
        '/password/change',
        { currentPassword: 'wrong', password: next },
        who.session,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await http(
        'POST',
        '/password/change',
        { currentPassword: password, password: next },
        who.session,
      )
    ).status,
    204,
  );
  assert.equal((await http('GET', '/session', undefined, who.session)).status, 200);
  assert.equal((await http('GET', '/session', undefined, other)).status, 401);
  await login(who.email, next);
  assert.ok(
    mail.messages.some(
      (message) => message.to === who.email && message.subject === 'VEGA пароль изменён',
    ),
  );
});
test('20 email confirmation is bound to current user and new mailbox; old mailbox notified', async () => {
  const who = await member(),
    stranger = await member();
  const other = await login(who.email);
  const email = `new-${randomUUID()}@vega.test`;
  assert.equal(
    (await http('POST', '/email/change-request', { email, currentPassword: password }, who.session))
      .status,
    202,
  );
  const token = mail.token(email, 'email_change');
  assert.equal(
    (await http('POST', '/email/change-confirm', { token }, stranger.session)).status,
    410,
  );
  assert.equal((await http('POST', '/email/change-confirm', { token }, who.session)).status, 204);
  assert.equal((await http('POST', '/email/change-confirm', { token }, who.session)).status, 410);
  assert.equal((await http('GET', '/session', undefined, other)).status, 401);
  assert.equal((await http('GET', '/session', undefined, who.session)).status, 200);
  await login(email);
  assert.equal((await http('POST', '/login', { email: who.email, password })).status, 401);
  assert.ok(
    mail.messages.some(
      (message) => message.to === who.email && message.subject === 'VEGA почта изменена',
    ),
  );
});
test('contracts list only routes that actually exist, with no token fields in device DTO', async () => {
  assert.equal(
    (
      await http('POST', '/password/reset', {
        token: '0'.repeat(64),
        password,
        userId: randomUUID(),
      })
    ).status,
    422,
  );
  const server = app.getHttpAdapter().getInstance();
  let operations = 0;
  for (const name of [
    'foundation',
    'identity',
    'platform',
    'works',
    'assets',
    'content',
    'editorial',
  ]) {
    const spec = JSON.parse(readFileSync('docs/contracts/' + name + '.openapi.json', 'utf8')) as {
      servers: { url: string }[];
      paths: Record<string, Record<string, unknown>>;
    };
    const base = spec.servers[0]!.url.replace(/\/$/, '');
    for (const [path, methods] of Object.entries(spec.paths))
      for (const method of Object.keys(methods)) {
        assert.ok(
          server.hasRoute({
            method: method.toUpperCase(),
            url: base + path.replace(/\{([^}]+)\}/g, ':$1'),
          }),
        );
        operations++;
      }
  }
  assert.equal(operations, 111);
});
test('20 committed password change survives SMTP failure and its non-secret notice can be retried', async () => {
  const who = await member();
  const actor = await identity.authenticate(who.session.cookie.split('=')[1]!);
  const failing = new IdentityService(
    authPool,
    hasher,
    {
      send: async () => {
        throw new Error('Synthetic mail outage');
      },
    },
    config,
  );
  const next = 'Synthetic outage replacement 20';
  await failing.changePassword(actor, password, next);
  const notice = (
    await owner.query(
      "SELECT id,delivery_state,template FROM identity_notifications WHERE user_id=$1 AND template='password_changed' ORDER BY created_at DESC LIMIT 1",
      [who.session.userId],
    )
  ).rows[0];
  assert.equal(notice.delivery_state, 'failed');
  await login(who.email, next);
  await identity.retryNotifications();
  assert.equal(
    (
      await owner.query('SELECT delivery_state FROM identity_notifications WHERE id=$1', [
        notice.id,
      ])
    ).rows[0].delivery_state,
    'sent',
  );
});

test('21 MFA encrypts factors, gates sessions, rejects replay and preserves MFA after password reset', async () => {
  const { email, session } = await member();
  const enrolled = await http('POST', '/mfa/enroll', { password }, session);
  assert.equal(enrolled.status, 200);
  const secret = String(enrolled.json.secret);
  const code = totp(secret, Math.floor(Date.now() / 30000));
  assert.equal((await http('POST', '/mfa/confirm', { code: 'abcdef' }, session)).status, 422);
  const counters = [-1, 0, 1].map((delta) => totp(secret, Math.floor(Date.now() / 30000) + delta));
  let invalid = '000000';
  while (counters.includes(invalid)) invalid = String(Number(invalid) + 1).padStart(6, '0');
  assert.equal((await http('POST', '/mfa/confirm', { code: invalid }, session)).status, 401);
  const confirmed = await http('POST', '/mfa/confirm', { code }, session);
  assert.equal(confirmed.status, 200);
  const codes = confirmed.json.recoveryCodes as string[];
  assert.equal(codes.length, 10);
  const raw = (
    await owner.query('SELECT * FROM identity_private.mfa_factors WHERE user_id=$1', [
      session.userId,
    ])
  ).rows[0];
  assert.ok(!JSON.stringify(raw).includes(secret));
  const pending = await login(email);
  assert.equal((await http('GET', '/sessions', undefined, pending)).status, 403);
  assert.equal((await http('POST', '/mfa/challenge', { code }, pending)).status, 401);
  assert.equal((await http('POST', '/mfa/challenge', { code: codes[0] }, pending)).status, 204);
  assert.equal((await http('POST', '/mfa/challenge', { code: codes[0] }, pending)).status, 401);
  assert.equal((await http('GET', '/sessions', undefined, pending)).status, 200);
  await http('POST', '/password/reset-request', { email });
  assert.equal(
    (await http('POST', '/password/reset', { token: mail.token(email, 'reset'), password })).status,
    204,
  );
  const resetSession = await login(email);
  assert.equal((await http('GET', '/sessions', undefined, resetSession)).status, 403);
  const actor = await identity.authenticate(resetSession.cookie.split('=')[1]!, true);
  await assert.rejects(
    identity.requireRecentMfa(actor),
    (error: unknown) => error instanceof IdentityError && error.code === 'MFA_STEP_UP_REQUIRED',
  );
  await assert.rejects(pool.query('SELECT * FROM identity_private.mfa_recovery_codes'));
});

test('21 operator recovery is audited, revokes sessions and requires enrollment rather than bypass', async () => {
  const { session, email } = await member();
  await assert.rejects(
    identity.recoverMfa(session.userId, 'TEST_CASE_21'),
    (error: unknown) => error instanceof IdentityError && error.code === 'OPERATOR_REQUIRED',
  );
  await operator.recoverMfa(session.userId, 'TEST_CASE_21');
  assert.equal((await http('GET', '/session', undefined, session)).status, 401);
  const pending = await login(email);
  assert.equal((await http('GET', '/sessions', undefined, pending)).status, 403);
  assert.equal((await http('POST', '/mfa/enroll', { password }, pending)).status, 200);
  assert.equal(
    (
      await owner.query('SELECT 1 FROM identity_private.operator_audit WHERE action=$1', [
        'mfa_recovery:' + session.userId + ':TEST_CASE_21',
      ])
    ).rowCount,
    1,
  );
});

test('22 service keys are scoped, rotate atomically, expire, revoke and audit service principals', async () => {
  const service = new ServiceAccounts(pool, identity);
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  const projectId = randomUUID();
  const created = await service.create(
    actor,
    'Synthetic integration',
    [{ action: 'works.read', projectId }],
    new Date(Date.now() + 60000),
  );
  await new AccessService(pool, identity).create(actor, {
    principalKind: 'service',
    principalId: created.accountId,
    action: 'works.read',
    effect: 'allow',
    scope: {},
    expiresAt: null,
  });
  const principal = await service.authorize(created.token, 'works.read', projectId);
  assert.equal(principal.kind, 'service');
  assert.equal(principal.id, created.accountId);
  await assert.rejects(
    identity.authenticate(created.token),
    (error: unknown) => error instanceof IdentityError && error.status === 401,
  );
  for (const [action, target] of [
    ['works.write', projectId],
    ['works.approve', projectId],
    ['works.read', randomUUID()],
  ])
    await assert.rejects(
      service.authorize(created.token, action!, target!),
      (error: unknown) => error instanceof IdentityError && error.code === 'SERVICE_SCOPE_DENIED',
    );
  const listed = await service.list(actor);
  assert.ok(!JSON.stringify(listed).includes(created.token));
  const persisted = (await owner.query('SELECT * FROM service_keys WHERE id=$1', [created.id]))
    .rows[0];
  assert.ok(!JSON.stringify(persisted).includes(created.token));
  const future = new ServiceAccounts(pool, identity, () => new Date(Date.now() + 120000));
  await assert.rejects(future.authorize(created.token, 'works.read', projectId));
  const [first, second] = await Promise.allSettled([
    service.rotate(actor, created.id, new Date(Date.now() + 60000)),
    service.rotate(actor, created.id, new Date(Date.now() + 60000)),
  ]);
  assert.equal([first, second].filter((result) => result.status === 'fulfilled').length, 1);
  const rotated = [first, second].find((result) => result.status === 'fulfilled');
  assert.ok(rotated?.status === 'fulfilled');
  await assert.rejects(service.authorize(created.token, 'works.read', projectId));
  await service.authorize(rotated.value.token, 'works.read', projectId);
  await service.revoke(actor, created.accountId);
  await assert.rejects(service.authorize(rotated.value.token, 'works.read', projectId));
  assert.ok(
    (
      await owner.query(
        "SELECT 1 FROM service_audit WHERE principal_kind='service' AND principal_id=$1 AND outcome='deny'",
        [created.accountId],
      )
    ).rowCount,
  );
  await assert.rejects(pool.query("UPDATE service_audit SET outcome='allow'"));
  await assert.rejects(
    service.create(
      actor,
      'No approval',
      [{ action: 'works.approve', projectId }],
      new Date(Date.now() + 60000),
    ),
  );
});

test('23 real browser invitation, login, MFA, logout-all, reset and expired-link guidance', async () => {
  const browser = await chromium.launch({
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    headless: true,
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const logs: string[] = [];
  page.on('console', (message) => logs.push(message.text()));
  page.on('pageerror', (error) => logs.push(error.message));
  const email = `browser-${randomUUID()}@vega.test`;
  try {
    await context.addCookies([
      {
        name: '__Host-vega_session',
        value: admin.cookie.split('=')[1]!,
        url: base,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto(base);
    assert.equal(
      (await context.request.get(base + '/v1/identity/session')).status(),
      200,
      'Browser session cookie must authenticate',
    );
    assert.equal(
      (await context.request.get(base + '/v1/identity/mfa/status')).status(),
      200,
      'Browser MFA status must load',
    );
    await page.getByLabel('Почта приглашённого', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Пригласить участника', exact: true }).click();
    await page.getByText('Приглашение отправлено.', { exact: true }).waitFor();
    await context.clearCookies();
    const invite = mail.token(email, 'invite');
    await page.goto(base + '/account/invite#token=' + invite);
    await page.waitForURL((url) => url.hash === '');
    assert.ok(!page.url().includes(invite));
    await page.getByLabel('Новый пароль (не менее 12 символов)', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Принять приглашение', exact: true }).click();
    await page
      .getByText('Приглашение принято. Войдите с новым паролем.', { exact: true })
      .waitFor();
    await page.getByLabel('Электронная почта', { exact: true }).fill(email);
    await page.getByLabel('Пароль', { exact: true }).fill(password);
    await page.getByLabel('Пароль', { exact: true }).press('Enter');
    await page.getByLabel('Текущий пароль для настройки MFA', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Настроить второй фактор', exact: true }).click();
    const secret = await page.getByLabel('Ключ настройки MFA', { exact: true }).innerText();
    await page
      .getByLabel('Код из приложения', { exact: true })
      .fill(totp(secret, Math.floor(Date.now() / 30000)));
    await page.getByRole('button', { name: 'Подтвердить настройку MFA', exact: true }).click();
    await page.getByRole('heading', { name: 'Сохраните резервные коды', exact: true }).waitFor();
    const codes = (await page.locator('pre').innerText()).split('\n');
    await page.getByRole('button', { name: 'Я сохранил коды', exact: true }).click();
    await page.getByRole('button', { name: 'Выйти на всех устройствах', exact: true }).click();
    await page.getByRole('heading', { name: 'Вход', exact: true }).waitFor();
    await page.getByLabel('Почта для восстановления', { exact: true }).fill(email);
    await page
      .getByRole('button', { name: 'Запросить восстановление пароля', exact: true })
      .click();
    await page
      .getByText('Если аккаунт допускает восстановление, письмо будет отправлено.', { exact: true })
      .waitFor();
    await page.goto(base + '/account/reset#token=' + mail.token(email, 'reset'));
    await page.getByLabel('Новый пароль для восстановления', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Установить новый пароль', exact: true }).click();
    await page
      .getByText('Пароль восстановлен. Войдите снова. Второй фактор сохранён.', { exact: true })
      .waitFor();
    await page.getByLabel('Электронная почта', { exact: true }).fill(email);
    await page.getByLabel('Пароль', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await page.getByLabel('Код MFA или резервный код', { exact: true }).fill(codes[0]!);
    await page.getByRole('button', { name: 'Подтвердить второй фактор', exact: true }).click();
    await page.getByRole('heading', { name: 'Устройства', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Выйти на всех устройствах', exact: true }).click();
    await page.getByRole('heading', { name: 'Вход', exact: true }).waitFor();
    await page.goto(base + '/account/invite#token=' + invite);
    await page.getByLabel('Новый пароль (не менее 12 символов)', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Принять приглашение', exact: true }).click();
    await page.getByText('Ссылка недействительна или истекла.', { exact: false }).waitFor();
    assert.ok(!logs.join('\n').includes(password));
    assert.ok(!logs.join('\n').includes(secret));
    assert.ok(!logs.join('\n').includes(invite));
    assert.ok(!logs.join('\n').includes(codes[0]!));
  } catch (error) {
    await page.screenshot({ path: 'artifacts/quality/security-ui-failure.png', fullPage: true });
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
});

test('24 default-deny policy covers contractor expiry, hierarchy, explicit deny and service intersection', async () => {
  const organizationId = randomUUID(),
    projectId = randomUUID(),
    workId = randomUUID(),
    id = randomUUID();
  const principal: Principal = { kind: 'user', id, organizationId };
  const scope = { organizationId, projectId, workId, module: 'director' };
  const grant: Grant = {
    principalKind: 'user',
    principalId: id,
    action: 'works.read',
    effect: 'allow',
    scope: { organizationId, projectId },
    expiresAt: new Date(Date.now() + 60000),
  };
  assert.equal(allowed(principal, 'works.read', scope, [], new Date()), false);
  assert.equal(allowed(principal, 'works.read', scope, [grant], new Date()), true);
  assert.equal(
    allowed(principal, 'works.read', { ...scope, projectId: randomUUID() }, [grant], new Date()),
    false,
  );
  assert.equal(allowed(principal, 'unknown', scope, [grant], new Date()), false);
  assert.equal(
    allowed(principal, 'works.read', scope, [grant], new Date(Date.now() + 120000)),
    false,
  );
  assert.equal(
    allowed(
      principal,
      'works.read',
      scope,
      [grant, { ...grant, effect: 'deny', scope: { organizationId, workId, projectId } }],
      new Date(),
    ),
    false,
  );
  assert.equal(
    allowed(
      principal,
      'works.read',
      scope,
      [{ ...grant, scope: { organizationId, module: 'book' } }],
      new Date(),
    ),
    false,
  );
  assert.equal(
    allowed(
      principal,
      'works.read',
      { ...scope, organizationId: randomUUID() },
      [grant],
      new Date(),
    ),
    false,
  );
  const service: Principal = {
    ...principal,
    kind: 'service',
    keyScopes: [{ action: 'works.read', projectId }],
  };
  assert.equal(allowed(service, 'works.read', scope, [grant], new Date()), false);
  assert.equal(
    allowed(service, 'works.read', scope, [{ ...grant, principalKind: 'service' }], new Date()),
    true,
  );
  assert.equal(
    allowed(
      { ...service, keyScopes: [] },
      'works.read',
      scope,
      [{ ...grant, principalKind: 'service' }],
      new Date(),
    ),
    false,
  );
  assert.equal(
    allowed(
      service,
      'works.approve',
      scope,
      [{ ...grant, principalKind: 'service', action: 'works.approve' }],
      new Date(),
    ),
    false,
  );
  const access = new AccessService(pool, identity);
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  const adminPrincipal: Principal = {
    kind: 'user',
    id: actor.userId,
    organizationId: actor.organizationId,
  };
  assert.equal(
    await access.check(adminPrincipal, 'works.read', { organizationId: actor.organizationId }),
    false,
  );
  const created = await access.create(actor, {
    principalKind: 'user',
    principalId: actor.userId,
    action: 'works.read',
    effect: 'allow',
    scope: {},
    expiresAt: null,
  });
  assert.equal(
    await access.check(adminPrincipal, 'works.read', { organizationId: actor.organizationId }),
    true,
  );
  const denied = await access.create(actor, {
    principalKind: 'user',
    principalId: actor.userId,
    action: 'works.read',
    effect: 'deny',
    scope: {},
    expiresAt: null,
  });
  assert.equal(
    await access.check(adminPrincipal, 'works.read', { organizationId: actor.organizationId }),
    false,
  );
  const policyScope = {
    organizationId: actor.organizationId,
    projectId: randomUUID(),
    workId: randomUUID(),
    module: 'book',
  };
  const scopedComparison = await new UnitOfWork(pool).run(
    { organizationId: actor.organizationId, actorId: actor.userId },
    async (c) => ({
      all: await access.grants(c, adminPrincipal),
      scoped: await access.grants(c, adminPrincipal, policyScope, 'works.read'),
    }),
  );
  assert.equal(
    allowed(adminPrincipal, 'works.read', policyScope, scopedComparison.all, new Date()),
    allowed(adminPrincipal, 'works.read', policyScope, scopedComparison.scoped, new Date()),
  );
  assert.ok(
    scopedComparison.scoped.some((g) => g.effect === 'deny' && g.scope.projectId === undefined),
    'organization deny survives scoped fetch',
  );
  await access.revoke(actor, denied.id);
  await access.revoke(actor, created.id);
});

test('24 HTTP grant management uses the common server policy and requires recent MFA', async () => {
  const result = await http(
    'POST',
    '/../access/grants',
    { principalKind: 'user', principalId: admin.userId, action: 'audit.read', effect: 'allow' },
    admin,
  );
  assert.equal(result.status, 200);
  assert.equal((await http('GET', '/../access/grants', undefined, admin)).status, 200);
  assert.equal(
    (await http('DELETE', '/../access/grants/' + String(result.json.id), undefined, admin)).status,
    204,
  );
  const { session } = await member();
  assert.equal((await http('GET', '/../access/grants', undefined, session)).status, 403);
});

test('25 FORCE RLS isolates companies, fails closed without context and clears pooled transactions', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  const organizationId = randomUUID(),
    foreignUser = randomUUID();
  await owner.query('INSERT INTO organizations(id,name) VALUES($1,$2)', [
    organizationId,
    'Synthetic second company',
  ]);
  await owner.query("INSERT INTO users(id,organization_id,email,state) VALUES($1,$2,$3,'active')", [
    foreignUser,
    organizationId,
    `foreign-${randomUUID()}@vega.test`,
  ]);
  const single = new Pool({ ...configuration('vega_test', 'app'), max: 1 });
  const worker = new Pool(configuration('vega_test', 'worker'));
  try {
    for (const table of [
      'organizations',
      'users',
      'memberships',
      'identity_tokens',
      'auth_sessions',
      'identity_notifications',
      'service_accounts',
      'service_keys',
      'service_audit',
      'access_grants',
    ]) {
      assert.equal((await single.query('SELECT * FROM ' + table)).rowCount, 0);
      const flags = (
        await owner.query(
          'SELECT relrowsecurity,relforcerowsecurity,pg_get_userbyid(relowner) AS owner FROM pg_class WHERE oid=$1::regclass',
          [table],
        )
      ).rows[0];
      assert.equal(flags.relrowsecurity, true);
      assert.equal(flags.relforcerowsecurity, true);
      assert.equal(flags.owner, 'vega_migrator');
    }
    const roles = (
      await owner.query(
        "SELECT rolname,rolsuper,rolbypassrls FROM pg_roles WHERE rolname IN ('vega_app','vega_worker','vega_identity')",
      )
    ).rows;
    assert.equal(roles.length, 3);
    assert.ok(roles.every((row) => !row.rolsuper && !row.rolbypassrls));
    await assert.rejects(worker.query('SELECT * FROM users'));
    const uow = new UnitOfWork(single),
      context = { organizationId: actor.organizationId, actorId: actor.userId };
    await uow
      .run(context, async (client) => {
        const rows = (await client.query('SELECT organization_id FROM users')).rows;
        assert.ok(rows.length > 0);
        assert.ok(rows.every((row) => row.organization_id === actor.organizationId));
        assert.equal(
          (await client.query('UPDATE users SET email=email WHERE id=$1', [foreignUser])).rowCount,
          0,
        );
        await assert.rejects(
          client.query(
            "INSERT INTO users(id,organization_id,email,state) VALUES($1,$2,$3,'invited')",
            [randomUUID(), organizationId, `blocked-${randomUUID()}@vega.test`],
          ),
        );
        // Failed statement aborts this transaction; intentional rollback is checked below.
        throw new Error('SYNTHETIC_ROLLBACK');
      })
      .catch((error) => assert.equal(error.message, 'SYNTHETIC_ROLLBACK'));
    assert.equal((await single.query('SELECT * FROM users')).rowCount, 0);
    await uow.run({ organizationId, actorId: foreignUser }, async (client) =>
      assert.equal(
        (await client.query('SELECT id FROM users WHERE id=$1', [foreignUser])).rowCount,
        1,
      ),
    );
    assert.equal((await single.query('SELECT * FROM users')).rowCount, 0);
    await assert.rejects(
      single.query('SELECT identity_private.credential_for($1)', [actor.userId]),
    );
    await assert.rejects(authPool.query('SELECT * FROM access_grants'));
    const invalid = await http(
      'POST',
      '/../access/grants',
      { principalKind: 'user', principalId: foreignUser, action: 'works.read', effect: 'allow' },
      admin,
    );
    assert.equal(invalid.status, 422);
    assert.ok(!invalid.body.includes(foreignUser));
    assert.ok(!invalid.body.includes('foreign key'));
  } finally {
    await single.end();
    await worker.end();
  }
});

test('26 mandatory approver, concurrent atomic transfer, membership protection and emergency pause', async () => {
  const projects = new Projects(pool, identity);
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  const first = await member(),
    second = await member(),
    third = await member();
  const created = await projects.create(actor, {
    name: 'Synthetic project 26',
    rightsHolder: { kind: 'organization', name: 'Synthetic company' },
    approverUserId: first.session.userId,
  });
  await assert.rejects(
    projects.run(actor, async (client) => {
      await client.query(
        "INSERT INTO projects(id,organization_id,name,rights_holder_kind,rights_holder_name) VALUES($1,$2,'Invalid','person','Synthetic')",
        [randomUUID(), actor.organizationId],
      );
    }),
  );
  const initial = await projects.get(actor, created.id);
  await assert.rejects(
    projects.run(actor, async (client) => {
      await client.query("UPDATE project_memberships SET state='revoked' WHERE id=$1", [
        initial.approver_membership_id,
      ]);
    }),
  );
  await assert.rejects(
    projects.revokeMember(actor, created.id, first.session.userId),
    (error: unknown) => error instanceof IdentityError && error.code === 'TRANSFER_APPROVER_FIRST',
  );
  const outcomes = await Promise.allSettled([
    projects.replaceApprover(actor, created.id, second.session.userId, 1, 'Transfer A'),
    projects.replaceApprover(actor, created.id, third.session.userId, 1, 'Transfer B'),
  ]);
  assert.equal(outcomes.filter((result) => result.status === 'fulfilled').length, 1);
  const current = await projects.get(actor, created.id);
  assert.equal(current.version, 2);
  const assigned = current.members.find(
    (row: { id: string }) => row.id === current.approver_membership_id,
  ) as { user_id: string };
  const winner = assigned.user_id === second.session.userId ? second : third;
  const winnerActor = await identity.authenticate(winner.session.cookie.split('=')[1]!);
  await projects.run(winnerActor, async (client) =>
    projects.requireApprover(client, winnerActor, created.id),
  );
  const firstActor = await identity.authenticate(first.session.cookie.split('=')[1]!);
  await assert.rejects(
    projects.run(firstActor, async (client) =>
      projects.requireApprover(client, firstActor, created.id),
    ),
  );
  await identity.blockUser(actor, winner.session.userId);
  assert.equal((await projects.get(actor, created.id)).approvalsPaused, true);
  await assert.rejects(
    projects.run(winnerActor, async (client) =>
      projects.requireApprover(client, winnerActor, created.id),
    ),
  );
  await projects.replaceApprover(
    actor,
    created.id,
    first.session.userId,
    2,
    'Emergency replacement after block',
  );
  assert.equal((await projects.get(actor, created.id)).approvalsPaused, false);
  await projects.run(firstActor, async (client) =>
    projects.requireApprover(client, firstActor, created.id),
  );
  assert.equal(
    (await owner.query('SELECT 1 FROM project_approver_history WHERE project_id=$1', [created.id]))
      .rowCount,
    3,
  );
  const remaining = winner.session.userId === second.session.userId ? third : second;
  const transferred = await Promise.all([
    http(
      'POST',
      '/../projects/' + created.id + '/approver',
      { userId: actor.userId, expectedVersion: 3, reason: 'Concurrent HTTP transfer A' },
      admin,
    ),
    http(
      'POST',
      '/../projects/' + created.id + '/approver',
      {
        userId: remaining.session.userId,
        expectedVersion: 3,
        reason: 'Concurrent HTTP transfer B',
      },
      admin,
    ),
  ]);
  assert.deepEqual(transferred.map((result) => result.status).sort(), [200, 412]);
  const stranger = await member();
  const strangerActor = await identity.authenticate(stranger.session.cookie.split('=')[1]!);
  await assert.rejects(projects.get(strangerActor, created.id));
});

test('27 project UI supports rights holder, scoped contractor and approver transfer with fresh MFA', async () => {
  const one = await member(),
    two = await member(),
    contractor = await member();
  const projects = new Projects(pool, identity),
    actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  const hidden = await projects.create(actor, {
    name: 'Closed synthetic project 27',
    rightsHolder: { kind: 'person', name: 'Synthetic author' },
    approverUserId: one.session.userId,
  });
  const browser = await chromium.launch({
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    headless: true,
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  try {
    await context.addCookies([
      {
        name: '__Host-vega_session',
        value: admin.cookie.split('=')[1]!,
        url: base,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto(base);
    await page.getByRole('button', { name: 'Проекты', exact: true }).click();
    await page.getByLabel('Название проекта', { exact: true }).fill('Open synthetic project 27');
    await page.getByLabel('Тип правообладателя', { exact: true }).selectOption('organization');
    await page
      .getByLabel('Имя или название правообладателя', { exact: true })
      .fill('Synthetic legal owner');
    await page.getByLabel('Утверждающий проекта', { exact: true }).selectOption(one.session.userId);
    await page.getByRole('button', { name: 'Создать проект', exact: true }).click();
    await page.getByRole('heading', { name: 'Open synthetic project 27', exact: true }).waitFor();
    const projectId = new URL(page.url()).searchParams.get('project')!;
    const currentSession = await identity.authenticate(admin.cookie.split('=')[1]!);
    await owner.query(
      "UPDATE auth_sessions SET mfa_verified_at=now()-interval '6 minutes' WHERE id=$1",
      [currentSession.sessionId],
    );
    await page.getByLabel('Новый утверждающий', { exact: true }).selectOption(two.session.userId);
    await page.getByLabel('Причина замены', { exact: true }).fill('Synthetic approval transfer');
    await page.getByRole('button', { name: 'Заменить утверждающего', exact: true }).click();
    await page
      .getByText('Действие недоступно. Проверьте права и подтвердите MFA в разделе «Аккаунт».', {
        exact: true,
      })
      .waitFor();
    assert.equal((await projects.get(actor, projectId)).version, 1);
    await page.getByRole('button', { name: 'Аккаунт', exact: true }).click();
    await page
      .getByLabel('Код MFA или резервный код', { exact: true })
      .fill(adminRecoveryCodes[0]!);
    await page.getByRole('button', { name: 'Подтвердить второй фактор', exact: true }).click();
    await page.getByText('Второй фактор подтверждён.', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'Проекты', exact: true }).click();
    await page.getByLabel('Новый утверждающий', { exact: true }).selectOption(two.session.userId);
    await page.getByLabel('Причина замены', { exact: true }).fill('Synthetic approval transfer');
    await page.getByRole('button', { name: 'Заменить утверждающего', exact: true }).click();
    await page.getByText('Утверждающий заменён.', { exact: true }).waitFor();
    await page
      .getByLabel('Добавляемый участник', { exact: true })
      .selectOption(contractor.session.userId);
    await page.getByRole('button', { name: 'Добавить участника в проект', exact: true }).click();
    await page.getByText('Участник добавлен.', { exact: false }).waitFor();
    await page
      .getByLabel('Участник для правила', { exact: true })
      .selectOption(contractor.session.userId);
    await page.getByLabel('Действие', { exact: true }).selectOption('projects.read');
    await page.getByRole('button', { name: 'Выдать правило доступа', exact: true }).click();
    await page.getByText('Правило сохранено.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Архивировать', exact: true }).click();
    await page.getByRole('button', { name: 'Восстановить из архива', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Восстановить из архива', exact: true }).click();
    await page.getByRole('button', { name: 'Архивировать', exact: true }).waitFor();
    await context.clearCookies();
    await context.addCookies([
      {
        name: '__Host-vega_session',
        value: contractor.session.cookie.split('=')[1]!,
        url: base,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto(base + '/?project=' + projectId);
    await page.getByRole('heading', { name: 'Open synthetic project 27', exact: true }).waitFor();
    assert.equal(
      await page.getByRole('button', { name: 'Сохранить настройки', exact: true }).count(),
      0,
    );
    await page.getByRole('button', { name: 'Список проектов', exact: true }).click();
    await page.getByRole('button', { name: 'Open synthetic project 27', exact: true }).waitFor();
    assert.equal(await page.getByText('Closed synthetic project 27', { exact: true }).count(), 0);
    await page.goto(base + '/?project=' + hidden.id);
    await page.getByRole('alert').filter({ hasText: 'Нет доступа к проекту' }).waitFor();
    assert.equal(await page.getByText('Closed synthetic project 27', { exact: true }).count(), 0);
    assert.equal((await context.request.get(base + '/v1/projects/' + hidden.id)).status(), 403);
  } catch (error) {
    await page.screenshot({ path: 'artifacts/quality/project-ui-failure.png', fullPage: true });
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
});

test('28 append-only audit, bounded target/time query, correlation and canary-safe telemetry', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  await new AccessService(pool, identity).create(actor, {
    principalKind: 'user',
    principalId: actor.userId,
    action: 'audit.read',
    effect: 'allow',
    scope: {},
    expiresAt: null,
  });
  const created = await http(
    'POST',
    '/../access/grants',
    { principalKind: 'user', principalId: actor.userId, action: 'projects.read', effect: 'allow' },
    admin,
    { 'x-correlation-id': 'audit-stage28' },
  );
  assert.equal(created.status, 200);
  const events = await http(
    'GET',
    '/../operations/audit?targetId=' + String(created.json.id),
    undefined,
    admin,
  );
  assert.equal(events.status, 200);
  const rows = events.json.items as {
    correlation_id: string;
    action: string;
    principal_id: string;
  }[];
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.correlation_id, 'audit-stage28');
  assert.equal(rows[0]!.action, 'access.created');
  assert.equal(rows[0]!.principal_id, actor.userId);
  await assert.rejects(pool.query("UPDATE audit_events SET outcome='deny'"));
  await assert.rejects(pool.query('DELETE FROM audit_events'));
  await assert.rejects(
    pool.query(
      "INSERT INTO audit_events(organization_id,principal_kind,action,target_kind,target_id,outcome,correlation_id) VALUES($1,'user','fake.event','project',$2,'allow','fake')",
      [actor.organizationId, randomUUID()],
    ),
  );
  const canary = 'CANARY_PASSWORD_AND_CONTENT_28_' + randomUUID();
  const failed = await http('POST', '/login', { email: adminEmail, password: canary });
  assert.equal(failed.status, 401);
  assert.ok(!failed.body.includes(canary));
  const metrics = await http('GET', '/../operations/metrics', undefined, admin);
  assert.equal(metrics.status, 200);
  assert.ok(!metrics.body.includes(canary));
  const all = await http('GET', '/../operations/audit', undefined, admin);
  assert.equal(all.status, 200);
  assert.ok(!all.body.includes(canary));
  assert.ok(
    (all.json.items as { action: string }[]).some((row) => row.action === 'identity.login_failed'),
  );
  assert.ok(
    (await owner.query("SELECT 1 FROM audit_events WHERE principal_kind='service'")).rowCount,
  );
  const ordinary = await member();
  assert.equal(
    (await http('GET', '/../operations/audit', undefined, ordinary.session)).status,
    403,
  );
});

test('29 administrative states, cancellation and structure-only duplication exclude grants and service keys', async () => {
  const projects = new Projects(pool, identity),
    actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  const created = await projects.create(actor, {
    name: 'Lifecycle source',
    rightsHolder: { kind: 'person', name: 'Synthetic rights owner' },
    approverUserId: actor.userId,
  });
  const root = randomUUID(),
    child = randomUUID();
  await projects.run(actor, async (client) => {
    await client.query(
      "INSERT INTO project_structure_nodes(id,organization_id,project_id,kind,name,position) VALUES($1,$2,$3,'folder','Synthetic structure',0)",
      [root, actor.organizationId, created.id],
    );
    await client.query(
      "INSERT INTO project_structure_nodes(id,organization_id,project_id,parent_id,kind,name,position) VALUES($1,$2,$3,$4,'studio','Storyboard studio',1)",
      [child, actor.organizationId, created.id, root],
    );
  });
  const accounts = new ServiceAccounts(pool, identity);
  const key = await accounts.create(
    actor,
    'Source-only key',
    [{ action: 'works.read', projectId: created.id }],
    new Date(Date.now() + 60000),
  );
  const stranger = await member();
  await new AccessService(pool, identity).create(actor, {
    principalKind: 'user',
    principalId: stranger.session.userId,
    action: 'projects.read',
    effect: 'allow',
    scope: { projectId: created.id },
    expiresAt: null,
  });
  assert.equal((await projects.lifecycle(actor, created.id, 'archive', 1)).status, 'archived');
  await assert.rejects(
    projects.run(actor, async (client) => projects.requireApprover(client, actor, created.id)),
  );
  await projects.lifecycle(actor, created.id, 'delete-request', 2);
  assert.equal((await projects.get(actor, created.id)).previous_status, 'archived');
  assert.equal(
    (await projects.lifecycle(actor, created.id, 'cancel-delete', 3)).status,
    'archived',
  );
  await projects.lifecycle(actor, created.id, 'restore', 4);
  await projects.lifecycle(actor, created.id, 'delete-request', 5);
  assert.equal((await projects.lifecycle(actor, created.id, 'cancel-delete', 6)).status, 'active');
  await assert.rejects(projects.lifecycle(actor, created.id, 'restore', 7));
  const copied = await projects.duplicate(actor, created.id, 'Structure copy', actor.userId);
  const nodes = (
    await owner.query(
      'SELECT id,parent_id,kind,name FROM project_structure_nodes WHERE project_id=$1 ORDER BY position',
      [copied.id],
    )
  ).rows;
  assert.equal(nodes.length, 2);
  assert.notEqual(nodes[0].id, root);
  assert.equal(nodes[1].parent_id, nodes[0].id);
  assert.equal(
    (
      await owner.query('SELECT 1 FROM access_grants WHERE project_id=$1 AND principal_id=$2', [
        copied.id,
        stranger.session.userId,
      ])
    ).rowCount,
    0,
  );
  assert.equal(
    (await owner.query('SELECT scopes FROM service_keys WHERE account_id=$1', [key.accountId]))
      .rowCount,
    1,
  );
  assert.ok(
    !JSON.stringify((await owner.query('SELECT scopes FROM service_keys')).rows).includes(
      copied.id,
    ),
  );
  await assert.rejects(pool.query('DELETE FROM projects WHERE id=$1', [created.id]));
  assert.equal(
    (await http('GET', '/../projects/' + copied.id, undefined, admin)).headers.etag,
    '"v1"',
  );
  assert.equal(
    (
      await http(
        'POST',
        '/../projects/' + copied.id + '/lifecycle',
        { action: 'archive', expectedVersion: 1 },
        admin,
        {},
        false,
      )
    ).status,
    428,
  );
  assert.equal(
    (
      await http(
        'POST',
        '/../projects/' + copied.id + '/lifecycle',
        { action: 'archive', expectedVersion: 1 },
        admin,
        { 'if-match': '"v999"' },
      )
    ).status,
    412,
  );
  const packageSchema = JSON.parse(
    readFileSync('docs/contracts/project-package.schema.json', 'utf8'),
  );
  assert.deepEqual(packageSchema.properties.project.properties.status.enum, [
    'active',
    'archived',
    'deleting',
  ]);
  assert.equal(packageSchema.properties.schema_version.const, '1.1');
  assert.equal(
    (
      await http(
        'POST',
        '/../projects/' + copied.id + '/lifecycle',
        { action: 'archive', expectedVersion: 1 },
        admin,
      )
    ).status,
    200,
  );
});

test('30 immutable complete revisions, stable node identity, composite FKs, parent cycles and HEAD concurrency', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!),
    projects = new Projects(pool, identity),
    repo = new WorksRepository();
  const project = await projects.create(actor, {
    name: 'Immutable revisions',
    rightsHolder: { kind: 'organization', name: 'Synthetic owner' },
    approverUserId: actor.userId,
  });
  const scope = await projects.run(actor, (client) =>
    repo.create(client, actor.organizationId, project.id, 'Synthetic work'),
  );
  const other = await projects.run(actor, (client) =>
    repo.create(client, actor.organizationId, project.id, 'Other work'),
  );
  const root = randomUUID(),
    scene = randomUUID(),
    shot = randomUUID();
  const nodes: SnapshotNode[] = [
    { id: root, parentId: null, kind: 'root', position: 0, data: {} },
    {
      id: scene,
      parentId: root,
      kind: 'scene',
      position: 0,
      data: { title: 'Синтетическая сцена', location: 'داخلي' },
    },
    {
      id: shot,
      parentId: scene,
      kind: 'shot',
      position: 0,
      data: { camera: { movement: 'pan' }, sound: 'synthetic' },
      text: 'Synthetic original bytes — привет — 안녕',
    },
  ];
  const first = await projects.run(actor, (client) => repo.snapshot(client, scope, null, nodes));
  const second = await projects.run(actor, (client) =>
    repo.snapshot(
      client,
      scope,
      first.id,
      nodes.map((node) => (node.id === shot ? { ...node, text: 'Synthetic revised bytes' } : node)),
    ),
  );
  const competitors = await Promise.allSettled([
    projects.run(actor, (client) => repo.snapshot(client, scope, second.id, nodes)),
    projects.run(actor, (client) => repo.snapshot(client, scope, second.id, nodes)),
  ]);
  assert.equal(competitors.filter((result) => result.status === 'fulfilled').length, 1);
  const saved = await projects.run(actor, async (client) => {
    assert.equal((await client.query('SELECT current_user AS role')).rows[0].role, 'vega_app');
    const revision = (
      await client.query('SELECT canonical_hash,schema_version FROM work_revisions WHERE id=$1', [
        first.id,
      ])
    ).rows[0];
    assert.equal(revision.canonical_hash, first.hash);
    assert.equal(revision.schema_version, 1);
    const text = (
      await client.query(
        'SELECT content,canonical_hash FROM text_versions WHERE revision_id=$1 AND node_id=$2',
        [first.id, shot],
      )
    ).rows[0];
    assert.equal(text.content, nodes[2]!.text);
    assert.equal(text.canonical_hash, contentHash(nodes[2]!.text!));
    await client.query("UPDATE works SET state='approved' WHERE id=$1", [scope.workId]);
    return text.content;
  });
  for (const sql of [
    'UPDATE text_versions SET content=content WHERE revision_id=$1',
    'DELETE FROM text_versions WHERE revision_id=$1',
    'UPDATE work_revisions SET manifest=manifest WHERE id=$1',
    'DELETE FROM work_revisions WHERE id=$1',
  ])
    await assert.rejects(projects.run(actor, (client) => client.query(sql, [first.id])));
  await assert.rejects(
    projects.run(actor, (client) =>
      client.query(
        'INSERT INTO text_versions(organization_id,project_id,work_id,revision_id,node_id,schema_version,content,canonical_bytes) VALUES($1,$2,$3,$4,$5,1,$6,$7)',
        [
          scope.organizationId,
          scope.projectId,
          scope.workId,
          first.id,
          scene,
          'Late append',
          Buffer.from('Late append'),
        ],
      ),
    ),
    /Snapshot is frozen/,
  );
  await assert.rejects(
    projects.run(actor, (client) =>
      client.query('UPDATE work_branches SET head_revision_id=$1 WHERE id=$2', [
        first.id,
        other.branchId,
      ]),
    ),
    (error: unknown) =>
      typeof error === 'object' && error !== null && 'code' in error && error.code === '23503',
  );
  await assert.rejects(
    projects.run(actor, (client) =>
      repo.snapshot(
        client,
        other,
        null,
        [{ id: randomUUID(), parentId: null, kind: 'root', position: 0, data: {} }],
        [first.id],
      ),
    ),
    (error: unknown) =>
      typeof error === 'object' && error !== null && 'code' in error && error.code === '23503',
  );
  const insertRevision = async (
    client: import('../../packages/persistence/src/index.js').PoolClient,
    id: string,
  ) => {
    const manifest = { nodes: [], parents: [] };
    await client.query(
      'INSERT INTO work_revisions(id,organization_id,project_id,work_id,branch_id,schema_version,manifest,canonical_bytes) VALUES($1,$2,$3,$4,$5,1,$6,$7)',
      [
        id,
        scope.organizationId,
        scope.projectId,
        scope.workId,
        scope.branchId,
        JSON.stringify(manifest),
        Buffer.from(canonicalJson(manifest)),
      ],
    );
  };
  await assert.rejects(
    projects.run(actor, async (client) => {
      const revision = randomUUID();
      await insertRevision(client, revision);
      const newShot = randomUUID();
      await client.query(
        "INSERT INTO work_nodes(id,organization_id,project_id,work_id,kind) VALUES($1,$2,$3,$4,'shot')",
        [newShot, scope.organizationId, scope.projectId, scope.workId],
      );
      await client.query(
        "INSERT INTO node_versions(organization_id,project_id,work_id,revision_id,node_id,kind,parent_node_id,position,schema_version,data,canonical_bytes) VALUES($1,$2,$3,$4,$5,'shot',$6,0,1,'{}',$7)",
        [
          scope.organizationId,
          scope.projectId,
          scope.workId,
          revision,
          newShot,
          scene,
          Buffer.from('{}'),
        ],
      );
    }),
    /same-revision scene/,
  );
  await assert.rejects(
    projects.run(actor, async (client) => {
      const a = randomUUID(),
        b = randomUUID();
      await insertRevision(client, a);
      await insertRevision(client, b);
      await client.query(
        'INSERT INTO revision_parents(organization_id,project_id,work_id,revision_id,parent_revision_id,parent_order) VALUES($1,$2,$3,$4,$5,0)',
        [scope.organizationId, scope.projectId, scope.workId, a, b],
      );
      await client.query(
        'INSERT INTO revision_parents(organization_id,project_id,work_id,revision_id,parent_revision_id,parent_order) VALUES($1,$2,$3,$4,$5,0)',
        [scope.organizationId, scope.projectId, scope.workId, b, a],
      );
    }),
    /Revision parent cycle/,
  );
  await assert.rejects(
    projects.run(actor, async (client) => insertRevision(client, randomUUID())),
    /snapshot root required/,
  );
  assert.equal(
    await projects.run(
      actor,
      async (client) =>
        (
          await client.query(
            'SELECT content FROM text_versions WHERE revision_id=$1 AND node_id=$2',
            [first.id, shot],
          )
        ).rows[0].content,
    ),
    saved,
  );
  await owner.query('GRANT UPDATE ON node_versions TO vega_app');
  try {
    await assert.rejects(
      projects.run(actor, (client) =>
        client.query('UPDATE node_versions SET position=position WHERE revision_id=$1', [first.id]),
      ),
      /Immutable version/,
    );
  } finally {
    await owner.query('REVOKE UPDATE ON node_versions FROM vega_app');
  }
  assert.equal(canonicalJson({ z: 2, a: 1 }), canonicalJson({ a: 1, z: 2 }));
  assert.throws(() => canonicalJson({ invalid: NaN }));
  const duplicated = await projects.duplicate(
    actor,
    project.id,
    'Containers without content',
    actor.userId,
  );
  assert.equal(
    (await owner.query('SELECT 1 FROM works WHERE project_id=$1', [duplicated.id])).rowCount,
    2,
  );
  assert.equal(
    (await owner.query('SELECT 1 FROM work_revisions WHERE project_id=$1', [duplicated.id]))
      .rowCount,
    0,
  );
});

test('31 snapshots, typed diff, restore and HEAD HTTP preconditions on app-role', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  await verifyRevisions(pool, identity, actor, (method, path, body, headers) =>
    http(method, path, body, admin, headers),
  );
});

test('32 exact approval, work lifecycle and immutable release return', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  const who = await member();
  const other = await identity.authenticate(who.session.cookie.split('=')[1]!);
  await verifyLifecycle(pool, owner, identity, actor, other);
});

test('33 working document ETag race, stable move, split/merge provenance and revision isolation', async () =>
  verifyDocuments(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));

test('34 bounded upload, interruption, idempotent finalize and private immutable S3 blob', async () => {
  await verifyUploads(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  );
});

test('35 sandbox scanner limits, malformed input, timeout and quarantine transition', async () =>
  verifyScanner(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!), storage));

test('36 protected ranges, another session denial and measured active-stream revocation', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  const who = await member();
  await verifyDownloads(pool, identity, actor, storage, base, admin.cookie, who.session.cookie);
});

test('37 immutable asset/license versions, precise usage blockers and unknown rights', async () => {
  await verifyRights(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  );
});

test('38 real browser upload, scanner, rights/evidence form and protected download isolation', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  const who = await member();
  await verifyAssetLibrary(pool, identity, actor, base, admin.cookie, who.session.cookie);
});

test('39 transactional business/audit/outbox and crash duplicate gap recovery', async () =>
  verifyEvents(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!), storage));

test('40 HTTP idempotency concurrency, stable committed replay, conflict and atomic rollback', async () =>
  verifyIdempotency(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    (body, key) => http('POST', '/../assets/uploads', body, admin, { 'idempotency-key': key }),
    base,
    admin.cookie,
    admin.csrf,
  ));

test('41 durable claim, fencing and restart checkpoints', async () =>
  verifyLeases(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));

test('42 retry cancellation and explicit simulator unknown outcome reconciliation', async () =>
  verifyRecovery(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));

test('43 job center partial reconciliation cancel reconnect and isolation', async () => {
  const who = await member();
  await verifyJobCenter(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
    who.session.cookie,
  );
});

test('44 synopsis-only seed and explicit immutable assumption decisions', async () => {
  await verifySeeds(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!));
});

test('45 typed canon versions and composite project/branch references', async () => {
  await verifyCanonVersions(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
  );
});

test('46 AC-004-007 conflicts branch isolation knowledge scenes and age after retime', async () => {
  await verifyContinuity(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!));
});

test('47 proposed snapshots exact approval immutable and unresolved blockers', async () => {
  const who = await member();
  await verifyCanonSnapshots(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    await identity.authenticate(who.session.cookie.split('=')[1]!),
  );
});

test('48 real browser incomplete seed correction and proposed canon snapshot', async () =>
  verifyCanonUI(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  ));

test('49 keyboard conflict sources shared graph/list and versioned timeline retime', async () =>
  verifyCanonExplorer(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  ));

test('50 typed screenplay roundtrip keyboard stable IDs and hidden export', async () => {
  verifyScreenplay();
  const fixture = await new Projects(pool, identity).create(
    await identity.authenticate(admin.cookie.split('=')[1]!),
    {
      name: 'Screenplay',
      approverUserId: admin.userId,
      rightsHolder: { kind: 'person', name: 'Synthetic' },
    },
  );
  await verifyScreenplayUI(base, admin.cookie, fixture.id);
});

test('content HTTP job idempotency and durable progress API', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  const f = await jobFixture(pool, identity, actor),
    key = randomUUID(),
    body = { projectId: f.projectId, items: ['safe'] };
  const created = await http('POST', '/../jobs', body, admin, { 'idempotency-key': key });
  assert.equal(created.status, 200);
  const replay = await http('POST', '/../jobs', body, admin, { 'idempotency-key': key });
  assert.deepEqual(replay.json, created.json);
  assert.equal(
    (await http('GET', '/../jobs/' + String(created.json.id), undefined, admin)).status,
    200,
  );
  await new (await import('../../packages/application/dist/index.js')).JobRecovery(f.jobs).cancel(
    actor,
    String(created.json.id),
  );
});

test('51: two real browser WebSockets converge, commit ACK dedup and reject foreign structure', async () => {
  await verifyCollaboration(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  );
});

test('52: encrypted recent buffer survives offline tab close and replays to cloud ACK', async () => {
  await verifyOffline(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  );
});

test('53: snapshot barrier, safe compaction, restart and restored epoch preserve immutable content', async () => {
  await verifyBarrier(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    owner,
  );
});

test('54: scoped comments, relative anchors, replies and proposal change only working content', async () => {
  const who = await member();
  await verifyComments(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    await identity.authenticate(who.session.cookie.split('=')[1]!),
  );
});

test('55: issue/comment tasks, scoped notifications and SMTP event dedup do not approve works', async () => {
  const who = await member();
  await verifyTasks(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    await identity.authenticate(who.session.cookie.split('=')[1]!),
  );
});

test('56: one structure projection, UUID-preserving scene commands and guarded undo in Chrome', async () => {
  await verifyStructure(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  );
});

test('57: deterministic page profile preserves long dialogue, page breaks and cursor mapping in Chrome', async () => {
  await verifyPagination(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  );
});

test('58: locked scene/page numbers, revision sets and semantic content marks', async () => {
  await verifyProduction(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!));
});

test('59: previewed scoped replacement and print reports preserve approved revisions', async () => {
  const who = await member();
  await verifyTools(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    await identity.authenticate(who.session.cookie.split('=')[1]!),
  );
});

test('60: typed history and confirmed restore create new revision/epoch, preserve approved hash in Chrome', async () => {
  await verifyVersions(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  );
});

test('61: three-way stable-ID merge preserves parents, conflicts and immutable provenance', async () => {
  await verifyMerge(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  );
});

test('62: twenty real WebSocket clients measure durable ACK and recover after API restart', async () => {
  await verifyTwentyClients(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
    admin.csrf,
    async () => {
      const port = Number(new URL(base).port);
      // Simulate process loss, including persistent HTTP connections owned by the browser.
      app.getHttpAdapter().getInstance().server.closeAllConnections();
      await app.close();
      await new Promise((resolve) => setTimeout(resolve, 5500));
      app = await createApplication({
        storage,
        identity,
        contentPool: pool,
        https: localCertificate(),
        ready: async () => true,
        webDirectory: 'apps/web/dist',
      });
      await app.listen(port, '127.0.0.1');
    },
  );
});

test('63: import review preserves source mapping, rejects missing review and deduplicates commit', async () => {
  await verifyImports(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!));
});

test(
  '64: Fountain 1.1 import/export preserves typed dual dialogue and escaped literals in isolated converter',
  verifyFountain,
);

test('65: safe FDX round-trip retains IDs/numbers/marks and rejects XXE', verifyFdx);

test('66: DOCX retains paragraphs/table/header/link text and reports uncertain styles', verifyDocx);

test(
  '67: RTF/TXT/paste preserve nonempty text with explicit encoding and reviewable exceptions',
  verifyTextImport,
);

test(
  '68: text PDF preserves annotated text/page order, geometry and mandatory ambiguity review',
  verifyPdfImport,
);

test('69: scanned PDF uses bounded real Tesseract with mandatory review and timeout creates no revision', async () => {
  await verifyOcrImport(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!));
});

test('70: Chrome corrects ambiguous PDF dialogue and order, confirms review and reopens persisted revision', async () => {
  await verifyImportReview(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  );
});

test('cross-stage 24/32/33/39/53/55/57/60: scoped tasks, revision outbox, tree projection and read-only approver UI', async () => {
  const who = await member();
  await verifyStageConsistency(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    await identity.authenticate(who.session.cookie.split('=')[1]!),
    base,
    admin.cookie,
  );
});
import { verifyExports } from '../integration/works/exports.js';

test('screenplay exports immutable artifact', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  await verifyExports(pool, identity, actor);
});
import { verifyAiBudget } from '../integration/ai/budget.js';

test('AI budget atomic reserves and journal', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  await verifyAiBudget(pool, identity, actor);
});
import { verifyAiJobs } from '../integration/ai/jobs.js';

test('AI jobs validation repair timeout duplicate', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  await verifyAiJobs(pool, identity, actor);
});
import { verifyAiProposals } from '../e2e/ai-proposals.spec.js';

test('AI proposals browser quote compare accept reject stale', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  await verifyAiProposals(pool, identity, actor, base, admin.cookie);
});
import { verifyStoryPlans } from '../integration/ai/story-plan.js';
import { verifyAiCredentialStorage } from '../integration/ai/credentials.js';
import { aiFixture } from '../integration/ai/fixture.js';
import { verifyCreativeStudio } from '../integration/ai/creative.js';
import { verifyNativeRefinement } from '../integration/ai/native-refinement.js';
test('184.2: native structured refinement accept reject restore and isolation', async () =>
  verifyNativeRefinement(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));
import { verifyCreativeEvolution } from '../integration/ai/creative-evolution.js';
test('177-185: creative refinement serial memory and editorial experience', async () =>
  verifyCreativeEvolution(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
  ));

test('creative studio durable multiformat generation quota concurrency RLS and edits', async () => {
  await verifyCreativeStudio(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
  );
});

test('admin OpenAI key encrypted persistence tenant RLS version and safe audit', async () => {
  await verifyAiCredentialStorage(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
  );
});

test('personal workspace member creates projects and uses an existing Gemini key across projects', async () => {
  const account = await member();
  const localIdentity = new IdentityService(authPool, hasher, mail, {
    ...config,
    localPasswordOnly: true,
    localWorkspace: true,
  });
  const actor = await localIdentity.authenticate(account.session.cookie.split('=')[1]!);
  assert.equal(actor.role, 'member');
  const { AiBudget, AiCredentials } = await import('../../packages/application/dist/index.js');
  const teamAdmin = await identity.authenticate(admin.cookie.split('=')[1]!);
  const { works, project } = await aiFixture(pool, identity, teamAdmin);
  const encryptionKey = randomBytes(32).toString('hex');
  const gemini = new AiCredentials(works.projects, encryptionKey, 'gemini');
  const key = 'AQ.syntheticLocalWorkspaceGeminiKey';
  await gemini.save(teamAdmin, key, (await gemini.status(teamAdmin)).version, project.id);
  const projects = new Projects(pool, localIdentity);
  const newProject = await projects.create(actor, {
    name: 'Personal comic',
    approverUserId: actor.userId,
    rightsHolder: { kind: 'person', name: 'Synthetic' },
  });
  const localGemini = new AiCredentials(projects, encryptionKey, 'gemini');
  assert.equal(await localGemini.loadForGeneration(actor, newProject.id), key);
  const budget = new AiBudget(projects);
  const quote = await budget.quote(
    actor,
    newProject.id,
    'image.variant-gemini-1',
    'image.variant',
    1,
  );
  assert.ok((await budget.reserve(actor, newProject.id, quote.id)).id);
  const saved = await localGemini.save(actor, key, (await localGemini.status(actor)).version);
  assert.equal(saved.projectId, undefined);
  assert.equal(await localGemini.loadForGeneration(actor, project.id), key);

  const { CreativeStudio, Works } = await import('../../packages/application/dist/index.js');
  const localWorks = new Works(pool, localIdentity);
  const openai = new AiCredentials(localWorks.projects, encryptionKey);
  await openai.save(
    actor,
    'sk-synthetic-personal-workspace-token',
    (await openai.status(actor)).version,
  );
  const studio = new CreativeStudio(localWorks, openai, () => ({
    async count() {
      throw new Error('Personal mode must not request a quota token count');
    },
    async generate() {
      return {
        responseId: 'personal-comic',
        model: 'gpt-6.1-sol',
        inputTokens: 200000,
        outputTokens: 100,
        complete: true,
        output: {
          artifacts: [
            {
              format: 'comic',
              title: 'Fox',
              summary: 'A fox in a forest.',
              sections: [{ heading: 'Page 1 · Panel 1', body: 'Draw a fox.' }],
              assumptions: [],
              factChecks: [],
            },
          ],
        },
      };
    },
  }));
  for (const topic of ['A fox in the forest', 'A fox in the city']) {
    const request = await studio.start(actor, newProject.id, randomUUID(), {
      topic,
      formats: ['comic'],
    });
    await studio.execute(actor, newProject.id, request.id);
    assert.equal((await studio.get(actor, newProject.id, request.id)).state, 'completed');
  }
  const info = await studio.info(actor, newProject.id);
  assert.equal(info.dailyLimitEnabled, false);
  assert.equal(info.quota.remaining, 0);
});

test('AI story plan empty partial seed optional review', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  await verifyStoryPlans(pool, identity, actor);
});
import { verifyScreenplayGeneration } from '../integration/ai/screenplay/generation.js';

test('AI screenplay complete checkpoints crash chunk retry', async () => {
  const actor = await identity.authenticate(admin.cookie.split('=')[1]!);
  await verifyScreenplayGeneration(pool, identity, actor);
});

import { verifyBatches } from '../integration/ai/batches.js';
test('81: generation batch key deduplicates jobs and reserve', async () =>
  verifyBatches(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));

import { verifyApprovalBundle } from '../integration/approval/bundle.js';
test('82: atomic canon and selected revisions approval rejects stale review', async () => {
  const other = await member();
  return verifyApprovalBundle(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    await identity.authenticate(other.session.cookie.split('=')[1]!),
  );
});

import { verifyDirectorModel } from '../integration/director/model.js';
test('83: canonical director model scoped immutable roundtrip', async () =>
  verifyDirectorModel(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));

import { verifyDirectorTiming } from '../integration/director/timing.js';
test('84: integer timing sound overlap target and immutable approval', async () =>
  verifyDirectorTiming(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));

import { verifyDirectorUI } from '../e2e/director.spec.js';
test('85: Chrome director table save reopen keyboard reorder and read-only API', async () =>
  verifyDirectorUI(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  ));

import { verifyDirectorGeneration } from '../integration/director/generation.js';
test('86: Fake shot plan mapping stale proposal and batch DAG', async () =>
  verifyDirectorGeneration(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
  ));

import { verifyDirectorExports } from '../visual/director/exports.js';
test('87: director JSON CSV DOCX PDF exact revision and shared timing', async () =>
  verifyDirectorExports(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));

import { verifyAdaptationProfiles } from '../integration/adaptations/profiles.js';
test('88: immutable format mandate exact sources and strict new fact issues', async () =>
  verifyAdaptationProfiles(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
  ));

import { verifyMappings } from '../integration/adaptations/mapping.js';
test('89: versioned many-to-many mapping and bounded dependency graph', async () =>
  verifyMappings(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));

import { verifyImpact } from '../integration/impact/revisions.js';
test('90: RevisionCreated direct transitive impact duplicate and immutable approved text', async () =>
  verifyImpact(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));
import { verifyLocalizationSegments } from '../integration/localization/segments.js';
test('123: immutable localization source stale approved target glossary project TM', async () =>
  verifyLocalizationSegments(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
  ));
import { verifyTranslationBatch } from '../integration/localization/batch.js';
test('124: independent19 Fake translation jobs budgets idempotency one-language failure', async () =>
  verifyTranslationBatch(pool, identity, await identity.authenticate(admin.cookie.split('=')[1]!)));
import { verifyLocalizationEditor } from '../e2e/localization.spec.js';
test('125: bilingual stale approved text human repair keyboard and approver-only API', async () => {
  const other = await member();
  await verifyLocalizationEditor(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    await identity.authenticate(other.session.cookie.split('=')[1]!),
    base,
    admin.cookie,
    other.session.cookie,
    other.session.csrf,
  );
});
import { verifyLanguagePreflight } from '../visual/languages/preflight.js';
test('126: Arabic copy mixed URL numbers CJK Thai Hindi Ethiopic glyph overflow exact layout proof', async () =>
  verifyLanguagePreflight(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
  ));
import { verifyLocales } from '../e2e/locales.spec.js';
test('127: Russian operator catalog notifications pseudo layout and19 real language renders', async () =>
  verifyLocales(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    base,
    admin.cookie,
  ));
import { verifyLayoutModel } from '../integration/layout/model.js';
test('128: immutable layout exact content refs units flow and locked spread snapshots', async () =>
  verifyLayoutModel(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
import { verifyLayoutEditor } from '../e2e/layout.spec.js';
test('129: Chrome frame numeric keyboard drag snapping save soft lock two-author conflict', async () => {
  const other = await member();
  await verifyLayoutEditor(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    await identity.authenticate(other.session.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  );
});
import { verifyLayoutFlow } from '../visual/layout/flow.js';
test('130: real Chrome textflow TOC footnotes page numbers PDF and translation growth blocker', async () =>
  verifyLayoutFlow(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));
import { verifyProductionProfiles } from '../e2e/production-profiles.spec.js';
test('131: versioned production profiles missing mandatory print parameters UI and immutable manifest refs', async () =>
  verifyProductionProfiles(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));

import { verifyReleases } from '../integration/releases/lifecycle.js';
import { verifyPublications } from '../integration/releases/publications.js';
test('190-193: approved book, coloring, comic and image publications', async () =>
  verifyPublications(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  ));
test('133-135: release preflight immutable candidate exact preview idempotent approval and revoke', async () => {
  await verifyReleases(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  );
});

import { verifySearch } from '../integration/search/search.js';
test('136: ACL FTS LSA source freshness rebuild and internal image similarity', async () => {
  const other = await member();
  await verifySearch(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
    await identity.authenticate(other.session.cookie.split('=')[1]!),
    base,
    admin.cookie,
  );
});

import { verifyPortability } from '../integration/portability/roundtrip.js';
test('138-140: signed package quarantine age wrong-key atomic project remap offline roundtrip', async () =>
  verifyPortability(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));

import { verifyDistribution } from '../integration/distribution/simulator.js';
test('141-142: simulator timeout after commit reconciliation stable operation recall history', async () =>
  verifyDistribution(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    storage,
  ));

import { verifyDistributionCenter } from '../e2e/distribution.spec.js';
test('143-144: Chrome distribution center statistics and signed webhook retry rotation DLQ ACL', async () => {
  const other = await member();
  await verifyDistributionCenter(
    pool,
    identity,
    await identity.authenticate(admin.cookie.split('=')[1]!),
    await identity.authenticate(other.session.cookie.split('=')[1]!),
    storage,
    base,
    admin.cookie,
  );
});
