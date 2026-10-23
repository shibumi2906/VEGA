import {
  narrativePackage,
  narrativePackageHtml,
  canonicalJson,
  contentHash,
  type NarrativeExpectation,
} from '@vega/domain';
import { Narratives } from '../service.js';
import {
  ComicExports,
  type StudioRenderer,
  type StudioExportDocument,
} from '../../comics/exports/service.js';
import { Comics } from '../../comics/service.js';
import type { VisualBibles } from '../../visual/bible.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export class NarrativeExports {
  readonly artifacts: ComicExports;
  constructor(
    readonly narratives: Narratives,
    bibles: VisualBibles,
    renderer?: StudioRenderer,
  ) {
    this.artifacts = new ComicExports(new Comics(bibles), renderer);
  }
  create(
    actor: Actor,
    projectId: string,
    id: string,
    format: string,
    expectations: NarrativeExpectation[],
  ) {
    return this.narratives.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.narratives.projects.loadActive(c, actor, projectId, 'works.export', true);
        if (!['json', 'html', 'pdf'].includes(format))
          throw new IdentityError(422, 'NARRATIVE_EXPORT_FORMAT');
        const row = await this.narratives.get(actor, projectId, id),
          approved = await c.query(
            'SELECT 1 FROM narrative_approvals WHERE organization_id=$1 AND project_id=$2 AND graph_revision_id=$3 AND canonical_hash=$4',
            [actor.organizationId, projectId, id, row.canonical_hash],
          );
        if (!approved.rowCount) throw new IdentityError(409, 'NARRATIVE_EXPORT_APPROVAL_REQUIRED');
        let content;
        try {
          content = narrativePackage(row.document, id, row.canonical_hash, expectations);
        } catch (e) {
          throw new IdentityError(
            422,
            e instanceof Error ? e.message : 'NARRATIVE_PACKAGE_INVALID',
          );
        }
        const document: StudioExportDocument = {
          kind: 'narrative',
          sourceId: id,
          sourceHash: row.canonical_hash,
          content,
          resources: [],
          languageLayerId: null,
          artworkHash: contentHash(canonicalJson([])),
        };
        return this.artifacts.enqueue(c, actor, projectId, document, format);
      },
    );
  }
}
export { narrativePackageHtml };
