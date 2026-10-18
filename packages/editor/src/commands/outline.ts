import {
  scriptBlockType,
  orderedBlocks,
  sceneGroups,
  type ScriptBlock,
} from '@vega/domain/screenplay';
export function screenplayOutline(nodes: ScriptBlock[]) {
  return sceneGroups(nodes).map((scene, index) => ({
    ...scene,
    index,
    characters: [
      ...new Set(
        scene.blocks.filter((n) => scriptBlockType(n) === 'character').map((n) => n.text ?? ''),
      ),
    ],
  }));
}
export function firstAppearances(nodes: ScriptBlock[]) {
  const result = new Map<string, string>();
  for (const n of orderedBlocks(nodes))
    if (scriptBlockType(n) === 'character' && n.text && !result.has(n.text))
      result.set(n.text, n.id);
  return result;
}
