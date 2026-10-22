import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  validateBook,
  type BookStyle,
  type SnapshotNode,
  type VersionRef,
} from '@vega/domain';
import type { WorkScope } from '@vega/persistence';
import { AiService, type AiRequest } from '../service.js';
import { buildContext } from '../context/manifest.js';
import { Books } from '../../books/service.js';
import { Adaptations } from '../../adaptations/service.js';
import { AdaptationMappings } from '../../adaptations/mapping/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export class BookGeneration {
  readonly books: Books;
  readonly adaptations: Adaptations;
  constructor(readonly ai: AiService) {
    this.books = new Books(ai.works);
    this.adaptations = new Adaptations(ai.works);
  }
  plan(actor: Actor, projectId: string, profileId: string) {
    return this.ai.works.projects.run(actor, async (c) => {
      const profile = await this.adaptations.load(c, actor, projectId, profileId);
      if (
        profile.profile.format !== 'book' ||
        profile.mandate.sources.some((r) => r.kind !== 'revision')
      )
        throw new IdentityError(422, 'BOOK_SOURCES_INVALID');
      const refs = profile.mandate.sources as Extract<VersionRef, { kind: 'revision' }>[];
      if (refs.length > 100) throw new IdentityError(422, 'BOOK_CHAPTER_LIMIT');
      const chapters = refs.map((source, i) => ({
        index: i,
        title: `Chapter ${i + 1}`,
        sources: [source],
        targetWords: 80,
      }));
      return {
        profileId,
        chapters,
        hash: contentHash(canonicalJson({ profile: profile.canonical_hash, chapters })),
        fake: true,
      };
    });
  }
  async start(
    actor: Actor,
    projectId: string,
    input: { profileId: string; planHash: string; quoteId: string; style: BookStyle },
  ) {
    return this.ai.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async () => {
        const plan = await this.plan(actor, projectId, input.profileId);
        if (plan.hash !== input.planHash) throw new IdentityError(412, 'BOOK_PLAN_STALE');
        const book = await this.books.create(
          actor,
          projectId,
          'Book adaptation · Fake',
          input.style,
        );
        const part = book.nodes.find((n) => n.data.type === 'part')!.id;
        const nodes = book.nodes.filter(
          (n) => !['chapter', 'paragraph'].includes(n.data.type as string),
        );
        nodes[0]!.data.profileId = input.profileId;
        for (const chapter of plan.chapters) {
          const id = randomUUID();
          nodes.push(
            {
              id,
              parentId: part,
              kind: 'scene',
              position: chapter.index,
              data: { type: 'chapter', title: chapter.title, sources: chapter.sources },
            },
            {
              id: randomUUID(),
              parentId: id,
              kind: 'beat',
              position: 0,
              data: { type: 'paragraph' },
              text: '',
            },
          );
        }
        const revision = await this.books.save(actor, book.scope, book.revision.id, nodes);
        const result = await this.enqueue(
          actor,
          book.scope,
          revision.id,
          nodes,
          undefined,
          input.quoteId,
        );
        const mapping = new AdaptationMappings(this.adaptations);
        await mapping.forRevision(
          actor,
          projectId,
          input.profileId,
          book.scope,
          revision.id,
          nodes,
        );
        return { ...result, scope: book.scope, revisionId: revision.id };
      },
    );
  }
  async enqueue(
    actor: Actor,
    scope: WorkScope,
    revisionId: string,
    nodes: SnapshotNode[],
    chapterId: string | undefined,
    quoteId: string,
  ) {
    return this.ai.works.projects.run(actor, async (c) => {
      await this.ai.works.authorize(c, actor, scope, true);
      validateBook(nodes);
      const chapters = nodes.filter(
        (n) => n.data.type === 'chapter' && (!chapterId || n.id === chapterId),
      );
      if (!chapters.length) throw new IdentityError(422, 'BOOK_CHAPTER_NOT_FOUND');
      const style = nodes.find((n) => n.kind === 'root')!.data.style as BookStyle;
      const refs = chapters.flatMap(
        (n) => n.data.sources as Extract<VersionRef, { kind: 'revision' }>[],
      );
      if (refs.some((r) => !r)) throw new IdentityError(422, 'BOOK_MAPPING_REQUIRED');
      const reservation = await this.ai.budget.reserveIn(c, actor, scope.projectId, quoteId),
        route = reservation.quote.route;
      if (
        route.capability !== 'book.chapter' ||
        reservation.quote.chunks !== chapters.length ||
        reservation.quote.max_units < 200
      )
        throw new IdentityError(422, 'BOOK_QUOTE_INVALID');
      const tasks = chapters.map((ch) => {
        const paragraph = nodes.find((n) => n.parentId === ch.id && n.data.type === 'paragraph');
        if (!paragraph) throw new IdentityError(422, 'BOOK_PARAGRAPH_REQUIRED');
        return {
          nodeId: paragraph.id,
          sceneId: ch.id,
          heading: String(ch.data.title),
          targetWords: 80,
          seed: canonicalJson({ format: 'book', style, sources: ch.data.sources }),
        };
      });
      const actual = await this.ai.sources(c, actor, scope, revisionId, refs);
      const request: AiRequest = {
        scope,
        revisionId,
        route,
        context: buildContext(actual.sources, route, await this.ai.policy(c, actor)),
        nodes,
        tasks,
        maxUnits: reservation.quote.max_units,
        kind: 'rewrite',
        sourceRefs: refs,
      };
      const id = randomUUID();
      await this.ai.insert(c, actor, id, reservation.id, request);
      return { id, fake: true, chapters: chapters.length };
    });
  }
  regenerate(
    actor: Actor,
    scope: WorkScope,
    input: { revisionId: string; chapterId: string; quoteId: string },
  ) {
    return this.ai.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.ai.works.authorize(c, actor, scope, true);
        const revision = await this.ai.works.read(c, scope, input.revisionId);
        return this.enqueue(
          actor,
          scope,
          revision.id,
          revision.nodes,
          input.chapterId,
          input.quoteId,
        );
      },
    );
  }
  async check(
    actor: Actor,
    scope: WorkScope,
    revisionId: string,
    terminology: { preferred: string; forbidden: string }[] = [],
  ) {
    const book = await this.books.get(actor, scope, revisionId),
      issues: { nodeId: string; code: string; detail: string }[] = [],
      seen = new Map<string, string>();
    for (const n of book.nodes) {
      if (n.data.ai)
        issues.push({
          nodeId: n.id,
          code: 'CONTINUITY_REVIEW_REQUIRED',
          detail: 'Fake output needs human review',
        });
      if (n.text?.trim()) {
        const text = n.text.trim().toLowerCase();
        if (seen.has(text))
          issues.push({ nodeId: n.id, code: 'REPETITION', detail: seen.get(text)! });
        seen.set(text, n.id);
        for (const term of terminology)
          if (text.includes(term.forbidden.toLowerCase()))
            issues.push({ nodeId: n.id, code: 'TERMINOLOGY', detail: term.preferred });
      }
    }
    return { revisionId, issues, canonChanged: false };
  }
}
