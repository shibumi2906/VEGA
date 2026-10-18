import { orderedBlocks, sceneGroups, type ScriptBlock } from '@vega/domain/screenplay';
export function screenplayOutline(nodes: ScriptBlock[]) {
  return sceneGroups(nodes).map((scene, index) => ({
    ...scene,
    index,
    characters: [
      ...new Set(scene.blocks.filter((n) => n.data.type === 'character').map((n) => n.text ?? '')),
    ],
  }));
}
export function firstAppearances(nodes: ScriptBlock[]) {
  const result = new Map<string, string>();
  for (const n of orderedBlocks(nodes))
    if (n.data.type === 'character' && n.text && !result.has(n.text)) result.set(n.text, n.id);
  return result;
}
