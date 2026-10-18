import { createHash, randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { paginateScreenplay } from '@vega/rendering';
import { scriptBlockType, sceneGroups, type ScriptBlock } from '@vega/domain/screenplay';
import { restoreText, type WorkScope } from '@vega/persistence';
import { canonicalJson } from '@vega/domain';
import { Collaboration } from '../../collaboration/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export interface SearchInput {
  query: string;
  replacement: string;
  blockType?: string;
}
export function replacementPreview(nodes: ScriptBlock[], input: SearchInput) {
  if (!input.query || input.query.length > 500 || input.replacement.length > 10000)
    throw new IdentityError(422, 'SEARCH_INVALID');
  const items = [];
  let matches = 0;
  for (const n of nodes) {
    if (n.kind === 'root' || (input.blockType && scriptBlockType(n) !== input.blockType)) continue;
    const text = n.text ?? '',
      count = text.split(input.query).length - 1;
    if (count) {
      matches += count;
      items.push({
        nodeId: n.id,
        before: text,
        after: text.split(input.query).join(input.replacement),
        count,
      });
    }
  }
  if (matches > 10000 || items.some((i) => i.after.length > 1000000))
    throw new IdentityError(413, 'REPLACE_LIMIT');
  return {
    items,
    matches,
    blocks: items.length,
    hash: createHash('sha256')
      .update(
        canonicalJson({
          input: {
            query: input.query,
            replacement: input.replacement,
            blockType: input.blockType ?? null,
          },
          items,
        }),
      )
      .digest('hex'),
  };
}
export function screenplayReport(nodes: ScriptBlock[]) {
  const visible = nodes.filter(
      (n) => scriptBlockType(n) !== 'hidden_note' && n.data.hidden !== true,
    ),
    words = (s: string) => (s.trim() ? s.trim().split(/\s+/u).length : 0),
    dialogue = visible.filter((n) => scriptBlockType(n) === 'dialogue'),
    scenes = sceneGroups(visible);
  return {
    profile: 'print-v1',
    blocks: visible.filter((n) => n.kind !== 'root').length,
    words: visible.reduce((sum, n) => sum + words(n.text ?? ''), 0),
    pages: paginateScreenplay(visible).length,
    dialogueWords: dialogue.reduce((sum, n) => sum + words(n.text ?? ''), 0),
    estimatedSeconds: Math.ceil(dialogue.reduce((sum, n) => sum + words(n.text ?? ''), 0) / 2.5),
    characters: [
      ...new Set(
        visible.filter((n) => scriptBlockType(n) === 'character').map((n) => n.text ?? ''),
      ),
    ].sort(),
    locations: [...new Set(scenes.map((s) => s.heading.split(/\s+[—–-]\s+/u)[0] ?? ''))].sort(),
    props: [
      ...new Set(
        visible.flatMap((n) =>
          Array.isArray(n.data.props)
            ? n.data.props.filter((p): p is string => typeof p === 'string')
            : [],
        ),
      ),
    ].sort(),
    daytime: scenes.map((s) => ({
      nodeId: s.id,
      value: s.heading.split(/\s+[—–-]\s+/u).at(-1) ?? '',
    })),
    scenes: scenes.length,
  };
}
export class ScreenplayTools {
  constructor(readonly sync: Collaboration) {}
  async preview(
    actor: Actor,
    scope: WorkScope,
    input: SearchInput & { documentId: string; epoch: string },
  ) {
    const s = await this.sync.exchange(actor, scope, input);
    return { ...replacementPreview(s.nodes, input), sequence: s.sequence, epoch: s.epoch };
  }
  async replace(
    actor: Actor,
    scope: WorkScope,
    input: SearchInput & {
      documentId: string;
      epoch: string;
      sequence: number;
      previewHash: string;
    },
  ) {
    return this.sync.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const s = await this.sync.exchange(actor, scope, input),
          preview = replacementPreview(s.nodes, input);
        if (s.sequence !== input.sequence || preview.hash !== input.previewHash)
          throw new IdentityError(412, 'REPLACE_PREVIEW_STALE');
        const state = (
            await c.query<{ state: Buffer }>(
              'SELECT state FROM collaboration_state WHERE document_id=$1 FOR UPDATE',
              [input.documentId],
            )
          ).rows[0]!,
          doc = restoreText(
            state.state,
            s.nodes.map((n) => n.id),
          );
        try {
          const vector = Y.encodeStateVector(doc);
          doc.transact(() => {
            for (const item of preview.items) {
              const t = doc.getText(item.nodeId);
              t.delete(0, t.length);
              t.insert(0, item.after);
            }
          });
          const bytes = Y.encodeStateAsUpdate(doc, vector);
          if (bytes.length > 65536) throw new IdentityError(413, 'REPLACE_UPDATE_LIMIT');
          await this.sync.exchange(actor, scope, {
            documentId: input.documentId,
            epoch: input.epoch,
            messageId: randomUUID(),
            update: Buffer.from(bytes).toString('base64'),
          });
          return { matches: preview.matches, blocks: preview.blocks };
        } finally {
          doc.destroy();
        }
      },
    );
  }
  report(actor: Actor, scope: WorkScope, revisionId: string) {
    return this.sync.works.projects.run(actor, async (c) => {
      await this.sync.works.authorize(c, actor, scope);
      const revision = await this.sync.works.read(c, scope, revisionId);
      return { revisionId, hash: revision.hash, ...screenplayReport(revision.nodes) };
    });
  }
}
