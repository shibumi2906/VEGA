import { validateEducationPackage } from './validation/package.js';
import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  validateLearner,
  validateTeacherKey,
  learnerDto,
  type LearnerDocument,
  type TeacherKey,
} from '@vega/domain';
import { Rights } from '../rights/service.js';
import { Adaptations } from '../adaptations/service.js';
import { Works } from '../works/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
interface LearnerRow {
  id: string;
  document_id: string;
  version: number;
  document: LearnerDocument;
  canonical_hash: string;
}
export class Education {
  constructor(readonly rights: Rights) {}
  get projects() {
    return this.rights.uploads.projects;
  }
  async validate(actor: Actor, projectId: string, document: LearnerDocument) {
    try {
      validateLearner(document);
    } catch {
      throw new IdentityError(422, 'EDUCATION_DOCUMENT_INVALID');
    }
    const works = new Works(this.projects.pool, this.projects.identity);
    await this.projects.run(actor, async (c) => {
      for (const t of document.tasks) {
        for (const ref of t.sources)
          await new Adaptations(works).authorizeRef(c, actor, projectId, ref);
        for (const image of t.illustrations) {
          const asset = await this.rights.version(c, actor, image.assetVersionId);
          if (asset.project_id !== projectId)
            throw new IdentityError(422, 'EDUCATION_RESOURCE_SCOPE_INVALID');
          const upload = await this.rights.uploads.load(c, actor, asset.upload_id);
          if (upload.state !== 'clean' || upload.mime !== 'image/png')
            throw new IdentityError(409, 'EDUCATION_CLEAN_PNG_REQUIRED');
        }
      }
    });
  }
  save(
    actor: Actor,
    projectId: string,
    input: { document: LearnerDocument; documentId?: string; expectedVersion: number },
  ) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.validate(actor, projectId, input.document);
        const documentId = input.documentId ?? randomUUID(),
          previous = Number(
            (
              await c.query(
                'SELECT coalesce(max(version),0) n FROM education_documents WHERE organization_id=$1 AND project_id=$2 AND document_id=$3',
                [actor.organizationId, projectId, documentId],
              )
            ).rows[0].n,
          );
        if (previous !== input.expectedVersion)
          throw new IdentityError(412, 'EDUCATION_VERSION_CONFLICT');
        if (input.documentId && !previous) throw new IdentityError(404, 'EDUCATION_NOT_FOUND');
        const document = learnerDto(input.document),
          bytes = canonicalJson(document);
        if (bytes.length > 4000000) throw new IdentityError(422, 'EDUCATION_SIZE_LIMIT');
        const id = randomUUID(),
          hash = contentHash(bytes);
        await c.query(
          'INSERT INTO education_documents(id,organization_id,project_id,document_id,version,document,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            id,
            actor.organizationId,
            projectId,
            documentId,
            previous + 1,
            JSON.stringify(document),
            hash,
            actor.userId,
          ],
        );
        return { id, documentId, version: previous + 1, hash };
      },
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query<LearnerRow>(
          'SELECT * FROM education_documents WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'EDUCATION_NOT_FOUND');
      await this.validate(actor, projectId, row.document);
      return {
        id: row.id,
        document_id: row.document_id,
        version: row.version,
        hash: row.canonical_hash,
        document: learnerDto(row.document),
        approved: !!(
          await c.query(
            'SELECT 1 FROM education_approvals WHERE organization_id=$1 AND project_id=$2 AND learner_revision_id=$3',
            [actor.organizationId, projectId, id],
          )
        ).rowCount,
        canEdit: await this.projects.access.check(this.projects.principal(actor), 'works.write', {
          organizationId: actor.organizationId,
          projectId,
        }),
        canTeacher: await this.projects.access.check(
          this.projects.principal(actor),
          'works.approve',
          { organizationId: actor.organizationId, projectId },
        ),
      };
    });
  }
  list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      return {
        items: (
          await c.query(
            "SELECT id,document_id,version,document->>'title' title FROM education_documents WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 100",
            [actor.organizationId, projectId],
          )
        ).rows,
      };
    });
  }
  saveKey(actor: Actor, projectId: string, document: TeacherKey) {
    try {
      validateTeacherKey(document);
    } catch {
      throw new IdentityError(422, 'EDUCATION_KEY_INVALID');
    }
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.projects.load(c, actor, projectId, 'works.approve');
        const learner = await this.get(actor, projectId, document.learnerRevisionId);
        if (learner.hash !== document.learnerHash)
          throw new IdentityError(412, 'EDUCATION_LEARNER_HASH_STALE');
        const issues = validateEducationPackage(
          learner.document,
          document,
          learner.id,
          learner.hash,
        );
        if (issues.some((i) => i.severity === 'error'))
          throw new IdentityError(422, 'EDUCATION_KEY_INCONSISTENT');
        const id = randomUUID(),
          hash = contentHash(canonicalJson(document));
        await c.query(
          'INSERT INTO education_keys(id,organization_id,project_id,learner_revision_id,document,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [
            id,
            actor.organizationId,
            projectId,
            learner.id,
            JSON.stringify(document),
            hash,
            actor.userId,
          ],
        );
        return { id, hash, artifactType: 'teacher-key' };
      },
    );
  }
  getKey(actor: Actor, projectId: string, id: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.approve');
      const row = (
        await c.query<{
          id: string;
          learner_revision_id: string;
          document: TeacherKey;
          canonical_hash: string;
        }>('SELECT * FROM education_keys WHERE organization_id=$1 AND project_id=$2 AND id=$3', [
          actor.organizationId,
          projectId,
          id,
        ])
      ).rows[0];
      if (!row) throw new IdentityError(404, 'EDUCATION_KEY_NOT_FOUND');
      await this.get(actor, projectId, row.learner_revision_id);
      return {
        id: row.id,
        document: row.document,
        hash: row.canonical_hash,
        artifactType: 'teacher-key',
      };
    });
  }
  approve(actor: Actor, projectId: string, id: string, hash: string) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.requireApprover(c, actor, projectId);
        const learner = await this.get(actor, projectId, id);
        if (learner.hash !== hash) throw new IdentityError(412, 'EDUCATION_APPROVAL_HASH_STALE');
        await c.query(
          'INSERT INTO education_approvals(organization_id,project_id,learner_revision_id,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
          [actor.organizationId, projectId, id, hash, actor.userId],
        );
        return { id, approved: true };
      },
    );
  }
  async artifact(actor: Actor, projectId: string, id: string, type: 'learner' | 'teacher') {
    await this.projects.run(actor, (c) => this.projects.load(c, actor, projectId, 'works.export'));
    const row =
      type === 'teacher'
        ? await this.getKey(actor, projectId, id)
        : await this.get(actor, projectId, id);
    return {
      artifactType: type === 'teacher' ? 'teacher-key' : 'learner-document',
      mime: 'application/json',
      hash: row.hash,
      bytes: Buffer.from(canonicalJson(row.document)).toString('base64'),
    };
  }
}
