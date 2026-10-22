import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  ImpactAnalysis,
  ImpactDecisions,
  Events,
  Canon,
  Books,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { mappingFixture } from '../adaptations/mapping.js';
export async function verifyImpactDecisions(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await mappingFixture(pool, identity, actor),
    impact = new ImpactAnalysis(f.mappings),
    decisions = new ImpactDecisions(impact);
  if (f.chapterRef.kind !== 'revision' || f.panelRef.kind !== 'revision')
    throw new Error('fixture refs');
  const chapterRef = f.chapterRef,
    panelRef = f.panelRef;
  const books = new Books(f.works),
    book = await books.create(actor, f.project.id, 'Impact manuscript', {
      language: 'en',
      style: 'Literary',
      pov: 'first',
      tense: 'past',
      font: 'DroidSansMono',
      fontSize: 12,
    });
  const bookChapter = book.nodes.find((n) => n.data.type === 'chapter')!.id,
    paragraph = book.nodes.find((n) => n.data.type === 'paragraph')!.id,
    note = randomUUID();
  const bookNodes = book.nodes.map((n) =>
    n.id === paragraph
      ? { ...n, text: 'Original book prose', data: { ...n.data, noteIds: [note] } }
      : n,
  );
  bookNodes.push({
    id: note,
    parentId: bookChapter,
    kind: 'beat',
    position: 1,
    data: { type: 'footnote' },
    text: 'Preserved note',
  });
  const bookRevision = await books.save(actor, book.scope, book.revision.id, bookNodes);
  const bookRef = {
    kind: 'revision' as const,
    projectId: f.project.id,
    workId: book.scope.workId,
    branchId: book.scope.branchId,
    revisionId: bookRevision.id,
    nodeId: bookChapter,
  };
  await f.mappings.save(
    actor,
    f.project.id,
    f.profileId,
    [
      ...f.entries,
      {
        id: randomUUID(),
        type: 'adapts',
        description: 'Source to book chapter',
        sources: [f.refs[0]!],
        consumers: [bookRef],
      },
    ],
    1,
  );
  const source = await f.works.save(
    actor,
    f.scope,
    f.source.id,
    f.nodes.map((n) => (n.id === f.nodes[2]!.id ? { ...n, text: 'New source fact' } : n)),
  );
  const event = (await new Events(pool).pending(actor)).find((e) => e.aggregate_id === source.id)!;
  const report = await impact.consume(actor, event);
  const canon = new Canon(f.works.projects),
    branch = await canon.branch(actor, f.project.id, 'Transfer'),
    entity = await canon.entity(actor, f.project.id, {
      branchId: branch.id,
      kind: 'character',
      label: 'Keeper',
    });
  const input = {
    key: randomUUID(),
    choices: [
      {
        ref: f.chapterRef,
        action: 'update' as const,
        reason: 'Apply source change',
        text: 'New chapter prose',
      },
      {
        ref: f.panelRef,
        action: 'keep_exception' as const,
        reason: 'Comic keeps its historical ending',
      },
    ],
    canon: {
      source: f.chapterRef as Extract<typeof f.chapterRef, { kind: 'revision' }>,
      fact: {
        branchId: branch.id,
        subjectVersionId: entity.versionId,
        predicate: 'new_fact',
        value: { type: 'string' as const, value: 'New adaptation fact' },
        time: { calendar: 'story', unit: 'year' as const, from: 1, to: null },
        sources: [{ kind: 'user' as const, id: actor.userId }],
      },
    },
  };
  const preview = await decisions.preview(actor, f.project.id, report.id!, input);
  assert.equal(preview.cost.amount, '0');
  await assert.rejects(
    decisions.decide(actor, f.project.id, report.id!, input, '0'.repeat(64)),
    /PREVIEW_STALE/,
  );
  const result = await decisions.decide(actor, f.project.id, report.id!, input, preview.hash);
  assert.deepEqual(
    await decisions.decide(actor, f.project.id, report.id!, input, preview.hash),
    result,
  );
  assert.equal(result.proposals.length, 1);
  const p = result.proposals[0]!;
  const candidate = await f.works.revision(actor, { ...f.targetScope, branchId: p.branchId }, p.id);
  assert.equal(candidate.nodes.find((n) => n.id === chapterRef.nodeId)!.text, 'New chapter prose');
  assert.equal(candidate.nodes.find((n) => n.id === panelRef.nodeId)!.text, 'Panel 1');
  assert.equal((await f.works.head(actor, f.targetScope)).head, f.chapterRef.revisionId);
  assert.equal(
    (
      await f.works.projects.run(actor, (c) =>
        c.query('SELECT count(*)::int n FROM canon_approvals WHERE project_id=$1', [f.project.id]),
      )
    ).rows[0].n,
    0,
  );
  assert.equal(result.canonProposal!.snapshot.kind, 'proposed');
  const bookInput = {
    key: randomUUID(),
    choices: [
      {
        ref: bookRef,
        action: 'update' as const,
        reason: 'Selective prose revision',
        text: 'Updated prose body',
      },
    ],
  };
  const bookPreview = await decisions.preview(actor, f.project.id, report.id!, bookInput);
  assert.equal(bookPreview.updates[0]!.before, 'Original book prose');
  assert.equal(bookPreview.updates[0]!.mode, 'chapter_first_prose_block');
  const bookDecision = await decisions.decide(
      actor,
      f.project.id,
      report.id!,
      bookInput,
      bookPreview.hash,
    ),
    proposed = bookDecision.proposals[0]!;
  const updatedBook = await books.get(actor, { ...book.scope, branchId: proposed.branchId });
  assert.equal(updatedBook.nodes.find((n) => n.id === paragraph)!.text, 'Updated prose body');
  assert.equal(updatedBook.nodes.find((n) => n.id === note)!.text, 'Preserved note');
  assert.deepEqual(updatedBook.nodes.find((n) => n.id === paragraph)!.data.noteIds, [note]);
  assert.equal((await books.get(actor, book.scope)).hash, bookRevision.hash);
  const taskInput = {
    key: randomUUID(),
    choices: [{ ref: f.chapterRef, action: 'task' as const, reason: 'Human review' }],
  };
  const tp = await decisions.preview(actor, f.project.id, report.id!, taskInput);
  const task = await decisions.decide(actor, f.project.id, report.id!, taskInput, tp.hash);
  assert.equal(task.tasks.length, 1);
  const changed = {
    ...input,
    choices: input.choices.map((c) => ({ ...c, reason: 'Changed reason' })),
  };
  const cp = await decisions.preview(actor, f.project.id, report.id!, changed);
  await assert.rejects(
    decisions.decide(actor, f.project.id, report.id!, changed, cp.hash),
    /KEY_REUSED/,
  );
}
