import { validateSnapshot, type SnapshotNode } from '@vega/domain';
import type { SceneProposal } from '../validation/scene.js';
export function validateCompleteness(
  expected: string[],
  outputs: SceneProposal[],
  nodes: SnapshotNode[],
) {
  validateSnapshot(nodes);
  if (
    new Set(expected).size !== expected.length ||
    outputs.length !== expected.length ||
    new Set(outputs.map((o) => o.sceneId)).size !== expected.length ||
    outputs.some((o, i) => o.sceneId !== expected[i])
  )
    throw new Error('AI_SCREENPLAY_INCOMPLETE');
  for (const id of expected) {
    const matches = nodes.filter(
      (n) => n.data.type === 'scene_heading' && (n.id === id || n.data.planSceneId === id),
    );
    const heading = matches[0];
    if (
      !heading ||
      matches.length !== 1 ||
      heading.data.type !== 'scene_heading' ||
      !nodes.some((n) => n.parentId === heading.id && n.text?.trim())
    )
      throw new Error('AI_SCREENPLAY_INCOMPLETE');
  }
}
