import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import {
  Books,
  WorkingDocuments,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { chapterHash, type SnapshotNode } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { aiFixture } from '../ai/fixture.js';
export async function bookFixture(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await aiFixture(pool, identity, actor),
    books = new Books(f.works);
  const created = await books.create(actor, f.project.id, 'Manuscript', {
    language: 'ru',
    style: 'Literary',
    pov: 'third_limited',
    tense: 'past',
    font: 'DroidSansMono',
    fontSize: 12,
  });
  const chapter = created.nodes.find((n) => n.data.type === 'chapter')!.id,
    paragraph = created.nodes.find((n) => n.data.type === 'paragraph')!.id;
  const note = randomUUID(),
    comment = randomUUID();
  const nodes: SnapshotNode[] = created.nodes.map((n) =>
    n.id === paragraph
      ? {
          ...n,
          text: 'A keeper chooses a path.',
          data: { ...n.data, noteIds: [note], commentIds: [comment] },
        }
      : n,
  );
  nodes.push(
    {
      id: note,
      parentId: chapter,
      kind: 'beat',
      position: 1,
      data: { type: 'footnote' },
      text: 'Source note',
    },
    {
      id: randomUUID(),
      parentId: chapter,
      kind: 'beat',
      position: 2,
      data: {
        type: 'table',
        rows: [
          ['Name', 'Value'],
          ['Signal', 'Moon'],
        ],
      },
      text: 'Observations',
    },
    {
      id: comment,
      parentId: chapter,
      kind: 'comment',
      position: 3,
      data: { type: 'comment' },
      text: 'Keep this reference',
    },
  );
  const saved = await books.save(actor, created.scope, created.revision.id, nodes);
  return {
    ...f,
    books,
    scope: created.scope,
    created,
    nodes,
    chapter,
    paragraph,
    note,
    comment,
    saved,
  };
}
export async function verifyBooks(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const f = await bookFixture(pool, identity, actor),
    doc = await new WorkingDocuments(f.works).open(actor, f.scope);
  const changed = f.nodes.map((n) =>
    n.id === f.paragraph ? { ...n, text: 'A revised keeper chooses a path.' } : n,
  );
  const next = await f.books.save(actor, f.scope, f.saved.id, changed);
  const reopened = await f.books.get(actor, f.scope);
  assert.equal(reopened.id, next.id);
  assert.deepEqual(
    reopened.nodes.find((n) => n.id === f.paragraph)!.data,
    changed.find((n) => n.id === f.paragraph)!.data,
  );
  assert.deepEqual(reopened.nodes.find((n) => n.data.type === 'table')!.data.rows, [
    ['Name', 'Value'],
    ['Signal', 'Moon'],
  ]);
  assert.equal(reopened.nodes.find((n) => n.id === f.note)!.text, 'Source note');
  const currentDoc = await new WorkingDocuments(f.works).open(actor, f.scope);
  assert.equal(currentDoc.id, doc.id);
  assert.equal(
    currentDoc.nodes.find((n) => n.id === f.paragraph)!.text,
    'A revised keeper chooses a path.',
  );
  await assert.rejects(
    f.books.approveChapter(actor, f.scope, {
      revisionId: f.saved.id,
      chapterId: f.chapter,
      hash: chapterHash(f.nodes, f.chapter),
      reason: 'Review',
    }),
    /STALE/,
  );
  await f.books.approveChapter(actor, f.scope, {
    revisionId: next.id,
    chapterId: f.chapter,
    hash: chapterHash(changed, f.chapter),
    reason: 'Exact chapter approval',
  });
  assert.equal((await f.books.get(actor, f.scope)).approvals.length, 1);
  const work = await f.works.projects.run(actor, (c) => f.works.lockWork(c, f.scope));
  assert.equal(work.approved_revision_id, null);
  const invalid = structuredClone(changed);
  invalid.find((n) => n.id === f.paragraph)!.data.noteIds = [randomUUID()];
  assert.throws(() => f.books.save(actor, f.scope, next.id, invalid), /LINK_INVALID/);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    await context.addCookies([
      {
        name: '__Host-vega_session',
        value: cookie.split('=')[1]!,
        url: base,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const page = await context.newPage();
    await page.goto(base + '/?project=' + f.project.id + '&section=books');
    const section = page.getByRole('region', { name: 'Книжная рукопись' });
    await section.getByLabel('Открыть рукопись', { exact: true }).selectOption(f.scope.branchId);
    await section.getByLabel('chapter ' + f.chapter, { exact: true }).fill('Updated chapter title');
    await section.getByLabel('POV книги', { exact: true }).selectOption('first');
    await expect(
      section.getByRole('button', { name: new RegExp('Глава утверждена ' + f.chapter) }),
    ).toBeDisabled();
    await expect(
      section.getByRole('button', { name: 'Экспорт книги epub', exact: true }),
    ).toBeDisabled();
    await section.getByRole('button', { name: 'Добавить сноску', exact: true }).click();
    await section
      .getByLabel(/^footnote /)
      .last()
      .fill('UI note body');
    await section.getByRole('button', { name: 'Сохранить рукопись', exact: true }).click();
    await expect(section.getByRole('status')).toContainText('Рукопись сохранена');
    const fromUi = await f.books.get(actor, f.scope);
    assert.equal(fromUi.nodes.find((n) => n.id === f.chapter)!.data.title, 'Updated chapter title');
    assert.equal(
      (fromUi.nodes.find((n) => n.kind === 'root')!.data.style as { pov: string }).pov,
      'first',
    );
    const noteIds = fromUi.nodes.find((n) => n.id === f.paragraph)!.data.noteIds as string[];
    assert.equal(noteIds.length, 2);
    assert.ok(fromUi.nodes.some((n) => noteIds.includes(n.id) && n.text === 'UI note body'));
    await section
      .getByRole('button', { name: 'Утвердить главу ' + f.chapter, exact: true })
      .click();
    await expect(
      section.getByRole('button', { name: 'Глава утверждена ' + f.chapter, exact: true }),
    ).toBeVisible();
  } finally {
    await browser.close();
  }
}
