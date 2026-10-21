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
    const heading = nodes.find((n) => n.id === id);
    if (
      !heading ||
      heading.data.type !== 'scene_heading' ||
      !nodes.some((n) => n.parentId === id && n.text?.trim())
    )
      throw new Error('AI_SCREENPLAY_INCOMPLETE');
  }
}
