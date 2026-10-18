/** These projections consume one ordered document; views never own alternate content. */
export interface ScriptBlock {
  id: string;
  position: number;
  parentId: string | null;
  kind: string;
  data: Record<string, unknown>;
  text?: string;
}
export function scriptBlockType(node: ScriptBlock): string {
  if (typeof node.data.type === 'string') return node.data.type;
  return (
    (
      {
        scene: 'scene_heading',
        shot: 'shot',
        character: 'character',
        location: 'note',
        comment: 'note',
        beat: 'action',
      } as Record<string, string>
    )[node.kind] ?? 'action'
  );
}
export function orderedBlocks<T extends ScriptBlock>(nodes: T[]) {
  const children = new Map<string | null, T[]>(),
    ids = new Set(nodes.map((n) => n.id));
  for (const node of nodes) {
    // Read projections may deliberately omit the root/filtered ancestors.
    // Canonical tree integrity is enforced by validateSnapshot at the write boundary.
    const parent = node.parentId !== null && ids.has(node.parentId) ? node.parentId : null;
    const list = children.get(parent) ?? [];
    list.push(node);
    children.set(parent, list);
  }
  const ordered: T[] = [],
    seen = new Set<string>();
  const visit = (parent: string | null) => {
    for (const n of (children.get(parent) ?? []).sort(
      (a, b) => a.position - b.position || a.id.localeCompare(b.id),
    )) {
      if (seen.has(n.id)) throw new Error('SCREENPLAY_TREE_INVALID');
      seen.add(n.id);
      if (n.kind !== 'root') ordered.push(n);
      visit(n.id);
    }
  };
  visit(null);
  if (seen.size !== nodes.length) throw new Error('SCREENPLAY_TREE_INVALID');
  return ordered;
}
export function sceneGroups<T extends ScriptBlock>(nodes: T[]) {
  const scenes: { id: string; heading: string; blocks: T[] }[] = [];
  for (const n of orderedBlocks(nodes)) {
    if (scriptBlockType(n) === 'scene_heading' || !scenes.length)
      scenes.push({ id: n.id, heading: n.text ?? '', blocks: [] });
    scenes.at(-1)!.blocks.push(n);
  }
  return scenes;
}
export type SceneCommand =
  | { type: 'moveScene'; nodeId: string; beforeId: string | null }
  | { type: 'splitScene'; nodeId: string; atId: string; newId: string; heading: string }
  | { type: 'mergeScene'; nodeId: string; sourceId: string }
  | { type: 'blockType'; nodeId: string; blockType: string };
export function applySceneCommand<T extends ScriptBlock>(nodes: T[], cmd: SceneCommand) {
  const root = nodes.find((n) => n.kind === 'root');
  if (!root || nodes.some((n) => n.kind !== 'root' && n.parentId !== root.id))
    throw new Error('SCENE_PROFILE_REQUIRES_FLAT_BLOCKS');
  const ordered = orderedBlocks(nodes),
    scenes = sceneGroups(nodes),
    scene = scenes.find((s) => s.id === cmd.nodeId),
    node = nodes.find((n) => n.id === cmd.nodeId);
  if ((!scene && cmd.type !== 'blockType') || !node || node.kind === 'root')
    throw new Error('SCENE_NOT_FOUND');
  let next = ordered;
  if (cmd.type === 'moveScene') {
    if (cmd.beforeId === cmd.nodeId) return nodes;
    const target = cmd.beforeId === null ? undefined : scenes.find((s) => s.id === cmd.beforeId);
    if (cmd.beforeId !== null && !target) throw new Error('SCENE_TARGET_INVALID');
    next = ordered.filter((n) => !scene!.blocks.includes(n));
    const at = target ? next.findIndex((n) => n.id === target.id) : next.length;
    next.splice(at, 0, ...scene!.blocks);
  } else if (cmd.type === 'splitScene') {
    const at = scene!.blocks.findIndex((n) => n.id === cmd.atId);
    if (
      at < 1 ||
      nodes.some((n) => n.id === cmd.newId) ||
      !cmd.heading.trim() ||
      cmd.heading.length > 300
    )
      throw new Error('SCENE_SPLIT_INVALID');
    const created = {
      ...node,
      id: cmd.newId,
      text: cmd.heading,
      data: { type: 'scene_heading', provenance: { operation: 'split', sourceId: node.id } },
      position: 0,
    } as T;
    next = [...ordered];
    next.splice(
      next.findIndex((n) => n.id === cmd.atId),
      0,
      created,
    );
  } else if (cmd.type === 'mergeScene') {
    const source = scenes.find((s) => s.id === cmd.sourceId);
    if (!source || source.id === scene!.id) throw new Error('SCENE_MERGE_INVALID');
    next = ordered.filter((n) => !source.blocks.includes(n));
    const last = scene!.blocks.at(-1)!,
      at = next.findIndex((n) => n.id === last.id) + 1;
    source.blocks[0]!.data = {
      ...source.blocks[0]!.data,
      type: 'action',
      provenance: { operation: 'merge', targetId: scene!.id },
    };
    next.splice(at, 0, ...source.blocks);
  } else {
    if (
      ![
        'scene_heading',
        'action',
        'character',
        'dialogue',
        'parenthetical',
        'transition',
        'shot',
        'montage',
        'note',
        'hidden_note',
        'custom',
        'act_heading',
        'sequence_heading',
      ].includes(cmd.blockType)
    )
      throw new Error('BLOCK_TYPE_INVALID');
    node.data = { ...node.data, type: cmd.blockType };
  }
  for (const [position, n] of next.entries()) n.position = position;
  return [...nodes.filter((n) => n.kind === 'root'), ...next];
}
