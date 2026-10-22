import { randomUUID } from 'node:crypto';
import {
  contentHash,
  canonicalJson,
  comicContainers,
  type ComicDocument,
  type VersionRef,
} from '@vega/domain';
import { Comics } from '../../comics/service.js';
import { Adaptations } from '../../adaptations/service.js';
import { VisualGeneration } from '../visual/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';

export class ComicGeneration {
  constructor(
    readonly comics: Comics,
    readonly visual: VisualGeneration,
  ) {}
  get works() {
    return this.visual.ai.works;
  }
  plan(actor: Actor, projectId: string, sources: VersionRef[], format: 'comic' | 'manhwa') {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.works.projects.load(c, actor, projectId, 'ai.run');
        if (
          !['comic', 'manhwa'].includes(format) ||
          !Array.isArray(sources) ||
          !sources.length ||
          sources.length > 100 ||
          sources.some((s) => s.kind !== 'revision')
        )
          throw new IdentityError(422, 'COMIC_SCENES_REQUIRED');
        const mappings: NonNullable<ComicDocument['panelSources']> = [];
        const containers = [];
        for (const source of sources) {
          await new Adaptations(this.works).authorizeRef(c, actor, projectId, source);
          if (source.kind !== 'revision') throw new IdentityError(422, 'COMIC_SCENES_REQUIRED');
          const revision = await this.works.read(
            c,
            { organizationId: actor.organizationId, ...source },
            source.revisionId,
          );
          const node = revision.nodes.find((n) => n.id === source.nodeId)!;
          const panelId = randomUUID();
          containers.push({
            id: randomUUID(),
            width: format === 'comic' ? 210 : 800,
            height: format === 'comic' ? 297 : 1200,
            safe: format === 'comic' ? 10 : 30,
            panels: [
              {
                id: panelId,
                x: format === 'comic' ? 10 : 30,
                y: format === 'comic' ? 10 : 30,
                width: format === 'comic' ? 190 : 740,
                height: format === 'comic' ? 277 : 1140,
                order: 0,
                notes:
                  'Fake panel plan: ' + String(node.text ?? node.data.title ?? '').slice(0, 1000),
              },
            ],
            ...(format === 'manhwa' ? { gapAfter: 80 } : {}),
          });
          mappings.push({ panelId, source, sourceHash: revision.hash });
        }
        const document: ComicDocument = {
          schemaVersion: 1,
          title: 'Scene panels · Fake',
          format,
          direction: format === 'comic' ? 'ltr' : 'vertical',
          series: { id: randomUUID(), title: 'Series' },
          issues: [
            {
              id: randomUUID(),
              title: 'Issue',
              chapters: [
                {
                  id: randomUUID(),
                  title: 'Chapter',
                  pages: format === 'comic' ? containers : [],
                  chunks:
                    format === 'manhwa' ? containers.map((c) => ({ ...c, gapAfter: 80 })) : [],
                  spreads: [],
                },
              ],
            },
          ],
          imageLayers: [],
          languageLayers: [],
          panelSources: mappings,
        };
        const saved = await this.comics.save(actor, projectId, { document, expectedVersion: 0 });
        return {
          ...saved,
          fake: true,
          provider: 'local-deterministic-fake',
          costMicros: '0',
          mapping: mappings,
        };
      },
    );
  }
  async proposeImage(
    actor: Actor,
    projectId: string,
    id: string,
    panelId: string,
    input: Parameters<VisualGeneration['create']>[2],
  ) {
    const row = await this.comics.get(actor, projectId, id);
    if (!comicContainers(row.document).some((c) => c.panels.some((p) => p.id === panelId)))
      throw new IdentityError(404, 'COMIC_PANEL_NOT_FOUND');
    return this.visual.create(actor, projectId, input);
  }
  attachImage(
    actor: Actor,
    projectId: string,
    id: string,
    input: { panelId: string; jobId: string; layerId?: string; expectedVersion: number },
  ) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        const row = await this.comics.get(actor, projectId, id),
          proposal = await this.visual.get(actor, input.jobId);
        if (
          proposal.project_id !== projectId ||
          proposal.decision !== 'accepted' ||
          !proposal.result_version_id
        )
          throw new IdentityError(409, 'COMIC_REVIEWED_IMAGE_REQUIRED');
        if (
          !comicContainers(row.document).some((c) => c.panels.some((p) => p.id === input.panelId))
        )
          throw new IdentityError(404, 'COMIC_PANEL_NOT_FOUND');
        const document = structuredClone(row.document);
        const existing = input.layerId
          ? document.imageLayers.find((l) => l.id === input.layerId && l.panelId === input.panelId)
          : undefined;
        if (input.layerId && !existing) throw new IdentityError(404, 'COMIC_IMAGE_LAYER_NOT_FOUND');
        const next = {
          id: existing?.id ?? randomUUID(),
          panelId: input.panelId,
          assetVersionId: proposal.result_version_id,
          bibleVersionId: proposal.request.input.bibleVersionId,
          opacity: existing?.opacity ?? 1,
        };
        if (existing) Object.assign(existing, next);
        else document.imageLayers.push(next);
        const saved = await this.comics.save(actor, projectId, {
          document,
          comicId: row.comic_id,
          expectedVersion: input.expectedVersion,
        });
        return {
          ...saved,
          changedLayerId: next.id,
          artworkHash: contentHash(canonicalJson(document.imageLayers)),
        };
      },
    );
  }
}
