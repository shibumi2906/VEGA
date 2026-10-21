import { canonicalJson, validateSnapshot, type SnapshotNode } from '@vega/domain';
import { orderedBlocks, scriptBlockType } from '@vega/domain/screenplay';
import { paginateScreenplay, screenplayProfile } from './index.js';
import { lockedPages, lockLabels, contentChanges, type ProductionBaseline } from './production.js';

export interface ExportProfile {
  version: 1;
  mode: 'clean' | 'production';
  notes: 'exclude' | 'visible';
  title: string;
  author: string;
  baseline?: ProductionBaseline;
  productionSetId?: string;
  production?: { label: string; date: string; color: string };
}
export function exportDocument(nodes: SnapshotNode[], profile: ExportProfile) {
  validateSnapshot(nodes);
  if (
    profile.version !== 1 ||
    !['clean', 'production'].includes(profile.mode) ||
    !['exclude', 'visible'].includes(profile.notes) ||
    typeof profile.title !== 'string' ||
    typeof profile.author !== 'string' ||
    profile.title.length > 500 ||
    profile.author.length > 500
  )
    throw new Error('EXPORT_PROFILE_INVALID');
  const hidden = new Set<string>();
  for (const n of [...nodes.filter((n) => n.kind === 'root'), ...orderedBlocks(nodes)])
    if (
      hidden.has(n.parentId ?? '') ||
      n.data.hidden === true ||
      scriptBlockType(n) === 'hidden_note' ||
      (profile.notes === 'exclude' && scriptBlockType(n) === 'note')
    )
      hidden.add(n.id);
  const visible = nodes.filter((n) => !hidden.has(n.id));
  const safeProfile = structuredClone(profile),
    visibleIds = new Set(visible.map((n) => n.id));
  if (safeProfile.baseline) {
    safeProfile.baseline.content = safeProfile.baseline.content.filter((n) => visibleIds.has(n.id));
    safeProfile.baseline.scenes = safeProfile.baseline.scenes.filter((n) => visibleIds.has(n.id));
    safeProfile.baseline.pages = safeProfile.baseline.pages.map((p) => ({
      ...p,
      nodeIds: p.nodeIds.filter((id) => visibleIds.has(id)),
      ...(p.lineKeys
        ? { lineKeys: p.lineKeys.filter((key) => visibleIds.has(key.split(':')[0]!)) }
        : {}),
    }));
  }
  const display = structuredClone(visible);
  const changes = profile.baseline
    ? new Set(contentChanges(visible, profile.baseline))
    : new Set<string>();
  if (profile.mode === 'production') {
    const labels = profile.baseline
      ? lockLabels(
          display.filter((n) => scriptBlockType(n) === 'scene_heading').map((n) => n.id),
          profile.baseline.scenes,
        )
      : null;
    for (const n of display) {
      if (scriptBlockType(n) === 'scene_heading')
        n.text = String(labels?.get(n.id) ?? n.data.sceneNumber ?? '') + '  ' + (n.text ?? '');
      if (changes.has(n.id)) n.text = '* ' + (n.text ?? '');
    }
  }
  const pages =
    profile.mode === 'production' && profile.baseline
      ? lockedPages(display, profile.baseline, 52)
      : paginateScreenplay(display, false, 52);
  return {
    schemaVersion: 1,
    profile: safeProfile,
    layout: { ...screenplayProfile, id: 'vega-export-letter-v1', rows: 52 },
    // JSON preserves the entire exportable tree, including custom data and hierarchy.
    nodes: structuredClone(visible).sort((a, b) => a.id.localeCompare(b.id)),
    pages,
  };
}
export type ExportDocument = ReturnType<typeof exportDocument>;
export const canonicalExport = (document: ExportDocument) => canonicalJson(document);
