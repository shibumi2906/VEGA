import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import {
  LayoutRenderer,
  LayoutExports,
  VisualBibles,
  Localization,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { ChromeStudioRenderer } from '../../../apps/worker/src/adapters/studio-export.js';
import { layoutFixture } from '../../integration/layout/model.js';
export async function verifyLayoutFlow(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await layoutFixture(pool, identity, actor, storage),
    current = await f.books.get(actor, f.scope),
    text = 'The keeper opens the door and chooses a new path through the garden. '.repeat(15),
    revision = await f.books.save(
      actor,
      f.scope,
      current.id,
      current.nodes.map((n) => (n.id === f.paragraph ? { ...n, text } : n)),
    ),
    d = structuredClone(f.d),
    story = d.stories[0]!,
    paragraph = story.blocks[0]!;
  paragraph.source.revisionId = revision.id;
  story.blocks = [
    {
      ...paragraph,
      id: randomUUID(),
      source: { ...paragraph.source, nodeId: f.chapter },
      role: 'heading',
    },
    paragraph,
    {
      ...paragraph,
      id: randomUUID(),
      source: { ...paragraph.source, nodeId: f.note },
      role: 'note',
      noteForBlockId: paragraph.id,
    },
  ];
  const first = d.spreads[0]!.pages[0]!,
    frame = first.frames[0]!;
  frame.y = 40;
  frame.height = 45;
  const second = structuredClone(first);
  second.id = randomUUID();
  second.frames[0]!.id = randomUUID();
  second.frames[0]!.y = 15;
  second.frames[0]!.height = 150;
  frame.nextFrameId = second.frames[0]!.id;
  d.spreads[0]!.pages.push(second);
  first.frames.push({
    ...frame,
    id: randomUUID(),
    kind: 'toc',
    storyId: null,
    nextFrameId: null,
    x: 10,
    y: 10,
    height: 25,
  });
  d.masters[0]!.header = 'Test book';
  d.masters[0]!.footer = '{page} / {pages}';
  const saved = await f.service.save(actor, f.project.id, { document: d, expectedVersion: 0 }),
    row = await f.service.get(actor, f.project.id, saved.id),
    renderer = new LayoutRenderer(),
    out = await renderer.render({ document: d, content: row.content, images: {} });
  assert.deepEqual(out.manifest.issues, []);
  assert.ok(out.pdf);
  assert.equal(out.manifest.pages, 2);
  assert.equal(out.manifest.blockPages[story.blocks[0]!.id], 1);
  assert.equal(out.manifest.notePages[story.blocks[2]!.id], 2);
  await mkdir('artifacts/stage130', { recursive: true });
  await writeFile('artifacts/stage130/book.pdf', out.pdf);
  await writeFile('artifacts/stage130/preview.png', out.preview!);
  await writeFile('artifacts/stage130/manifest.json', JSON.stringify(out.manifest, null, 2));
  const inspected = spawnSync(
    'python',
    [
      '-c',
      'import json,sys; from pypdf import PdfReader; p=PdfReader(sys.argv[1]); print(json.dumps(dict(pages=len(p.pages),text="\\n".join(v.extract_text() for v in p.pages))))',
      'artifacts/stage130/book.pdf',
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  assert.equal(inspected.status, 0, String(inspected.error ?? inspected.stderr));
  const pdf = JSON.parse(inspected.stdout);
  assert.equal(pdf.pages, 2);
  assert.match(pdf.text, /Chapter 1/);
  assert.match(pdf.text, /Source note/);
  assert.match(pdf.text, /1 \/ 2/);
  assert.match(pdf.text, /2 \/ 2/);
  await writeFile('artifacts/stage130/book.txt', pdf.text);

  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  const exports = new LayoutExports(
      f.service,
      new VisualBibles(f.service.rights),
      new ChromeStudioRenderer(),
    ),
    job = await exports.create(actor, f.project.id, saved.id, 'pdf'),
    claim = await exports.artifacts.jobs.claim(actor, randomUUID());
  assert.equal(claim!.id, job.id);
  await exports.artifacts.execute(actor, {
    id: job.id,
    workerId: claim!.lease_owner!,
    token: claim!.fencing_token,
  });
  assert.ok((await exports.artifacts.get(actor, job.id)).bytes);
  const loc = new Localization(f.works),
    source = await loc.source(actor, f.scope, f.paragraph, 'en'),
    target = await loc.target(actor, f.project.id, source.id, {
      locale: 'ru',
      text: text.repeat(30),
      expectedVersion: 0,
    });
  paragraph.translationTargetId = target.id;
  d.stories[0]!.blocks[1]!.translationTargetId = target.id;
  const grown = await f.service.save(actor, f.project.id, { document: d, expectedVersion: 0 }),
    grownRow = await f.service.get(actor, f.project.id, grown.id),
    overflow = await renderer.render({ document: d, content: grownRow.content, images: {} });
  assert.ok(overflow.manifest.issues.some((i) => i.startsWith('TEXT_OVERFLOW')));
  assert.equal(overflow.pdf, null);
  await writeFile('artifacts/stage130/overflow.json', JSON.stringify(overflow.manifest, null, 2));
}
