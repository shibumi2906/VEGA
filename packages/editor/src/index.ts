import { Schema, type NodeSpec, type Node as PMNode } from 'prosemirror-model';
import { TextSelection, EditorState, Plugin, type Command } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { keymap } from 'prosemirror-keymap';
import {
  screenplayBlockTypes,
  screenplayBlock,
  parseScreenplay,
  type ScreenplayBlockType,
  type ScreenplayDocument,
} from '@vega/domain/screenplay';
const attrs = {
  id: { default: null },
  extension: { default: 'none' },
  hidden: { default: false },
  customName: { default: null },
};
const nodes: Record<string, NodeSpec> = { doc: { content: 'block+' }, text: { group: 'inline' } };
for (const type of screenplayBlockTypes) {
  nodes[type] = {
    ...(type === 'dialogue_group' ? {} : { group: 'block' }),
    content:
      type === 'dual_dialogue'
        ? 'dialogue_group dialogue_group'
        : type === 'dialogue_group'
          ? 'character (dialogue | parenthetical)+'
          : 'inline*',
    attrs,
    toDOM: (node) => [
      'div',
      {
        'data-type': type,
        'data-block-id': node.attrs.id,
        'data-extension': node.attrs.extension,
        'data-custom-name': node.attrs.customName ?? '',
        'data-hidden': String(node.attrs.hidden),
        class: 'screenplay-block screenplay-' + type,
      },
      0,
    ],
    parseDOM: [
      {
        tag: 'div[data-type="' + type + '"]',
        getAttrs: (dom) => ({
          id: (dom as HTMLElement).dataset.blockId ?? null,
          extension: (dom as HTMLElement).dataset.extension ?? 'none',
          hidden: (dom as HTMLElement).dataset.hidden === 'true',
          customName: (dom as HTMLElement).dataset.customName || null,
        }),
      },
    ],
  };
}
export const screenplaySchema = new Schema({
  nodes,
  marks: {
    strong: { toDOM: () => ['strong', 0], parseDOM: [{ tag: 'strong' }] },
    em: { toDOM: () => ['em', 0], parseDOM: [{ tag: 'em' }] },
  },
});
export function toProseMirror(doc: ScreenplayDocument) {
  const { schemaVersion: _, ...json } = parseScreenplay(JSON.stringify(doc));
  void _;
  return screenplaySchema.nodeFromJSON(json);
}
export function fromProseMirror(doc: PMNode) {
  return parseScreenplay(JSON.stringify({ schemaVersion: 1, ...doc.toJSON() }));
}
export const changeBlockType =
  (type: ScreenplayBlockType): Command =>
  (state, dispatch) => {
    const node = state.selection.$from.parent;
    if (!node.isTextblock || ['dual_dialogue', 'dialogue_group'].includes(type)) return false;
    const pos = state.selection.$from.before();
    if (dispatch)
      dispatch(
        state.tr.setNodeMarkup(pos, screenplaySchema.nodes[type], {
          ...node.attrs,
          id: node.attrs.id,
        }),
      );
    return true;
  };
const split: Command = (state, dispatch) => {
  const node = state.selection.$from.parent;
  if (!node.isTextblock) return false;
  const next =
    node.type.name === 'character'
      ? 'dialogue'
      : node.type.name === 'scene_heading'
        ? 'action'
        : node.type.name;
  try {
    const tr = state.tr.split(state.selection.from, 1, [
      { type: screenplaySchema.nodes[next]!, attrs: { ...node.attrs, id: crypto.randomUUID() } },
    ]);
    if (dispatch) dispatch(tr);
    return true;
  } catch {
    return false;
  }
};
const stableIds = new Plugin({
  appendTransaction(transactions, _old, state) {
    if (!transactions.some((t) => t.docChanged)) return null;
    const seen = new Set<string>(),
      tr = state.tr;
    state.doc.descendants((node, pos) => {
      if (node.isText) return;
      const id = node.attrs.id;
      if (!id || seen.has(id)) {
        const fresh = crypto.randomUUID();
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, id: fresh });
        seen.add(fresh);
      } else seen.add(id);
    });
    return tr.docChanged ? tr : null;
  },
});
function syncDOMSelection(view: EditorView) {
  const selection = view.dom.ownerDocument.getSelection();
  if (
    !selection?.anchorNode ||
    !selection.focusNode ||
    !view.dom.contains(selection.anchorNode) ||
    !view.dom.contains(selection.focusNode)
  )
    return;
  try {
    const anchor = view.posAtDOM(selection.anchorNode, selection.anchorOffset),
      head = view.posAtDOM(selection.focusNode, selection.focusOffset);
    if (
      view.state.doc.resolve(anchor).parent.isTextblock &&
      view.state.doc.resolve(head).parent.isTextblock &&
      (view.state.selection.anchor !== anchor || view.state.selection.head !== head)
    )
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)));
  } catch {
    /* DOM can be replaced during an input composition. */
  }
}
export function mountScreenplay(
  element: HTMLElement,
  doc: ScreenplayDocument,
  onChange: (doc: ScreenplayDocument) => void,
) {
  const view = new EditorView(element, {
    state: EditorState.create({
      schema: screenplaySchema,
      doc: toProseMirror(doc),
      plugins: [
        stableIds,
        keymap({
          'Mod-Alt-1': changeBlockType('scene_heading'),
          'Mod-Alt-2': changeBlockType('action'),
          'Mod-Alt-3': changeBlockType('character'),
          'Mod-Alt-4': changeBlockType('dialogue'),
          'Mod-Alt-5': changeBlockType('note'),
          'Mod-Alt-6': changeBlockType('hidden_note'),
          Enter: split,
        }),
      ],
    }),
    handleDOMEvents: {
      mouseup: (view) => {
        syncDOMSelection(view);
        return false;
      },
    },
    handleKeyDown: (view) => {
      syncDOMSelection(view);
      return false;
    },
    attributes: { role: 'textbox', 'aria-label': 'Сценарий', 'aria-multiline': 'true' },
    dispatchTransaction(tr) {
      const result = view.state.applyTransaction(tr);
      view.updateState(result.state);
      if (result.transactions.some((t) => t.docChanged))
        onChange(fromProseMirror(result.state.doc));
    },
  });
  return view;
}
export function insertDualDialogue(view: EditorView) {
  const node = screenplaySchema.nodeFromJSON(screenplayBlock('dual_dialogue'));
  view.dispatch(view.state.tr.insert(view.state.doc.content.size, node));
}
export function setExtension(view: EditorView, extension: string) {
  const n = view.state.selection.$from.parent;
  if (!n.isTextblock) return;
  view.dispatch(
    view.state.tr.setNodeMarkup(view.state.selection.$from.before(), undefined, {
      ...n.attrs,
      extension,
    }),
  );
}

export function setCustomName(view: EditorView, name: string) {
  const n = view.state.selection.$from.parent;
  if (!n.isTextblock || n.type.name !== 'custom') return;
  view.dispatch(
    view.state.tr.setNodeMarkup(view.state.selection.$from.before(), undefined, {
      ...n.attrs,
      customName: name.slice(0, 100),
    }),
  );
}
export * from './collaboration/client.js';
export * from './commands/outline.js';
export { clearRecent } from './collaboration/buffer.js';
