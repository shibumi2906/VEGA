import * as Y from 'yjs';
/** The only shared values are plain text attached to server-owned node UUIDs. */
export function validateTextState(doc: Y.Doc, ids: Set<string>) {
  if (doc.store.pendingStructs || doc.store.pendingDs) throw new Error('INCOMPLETE_UPDATE');
  for (const [id, value] of doc.share) {
    if (!ids.has(id) || !(value instanceof Y.Text) || value._map.size)
      throw new Error('TEXT_SCOPE_INVALID');
    if (
      value
        .toDelta()
        .some(
          (d: { insert: unknown; attributes?: unknown }) =>
            typeof d.insert !== 'string' || d.attributes,
        )
    )
      throw new Error('TEXT_FORMAT_INVALID');
    if (value.length > 1_000_000) throw new Error('TEXT_LIMIT');
  }
  if (Y.encodeStateAsUpdate(doc).length > 2_097_152) throw new Error('DOCUMENT_LIMIT');
}
export function restoreText(state: Uint8Array, ids: Iterable<string>) {
  const doc = new Y.Doc();
  // Yjs needs the expected root types before decoding an update.
  for (const id of ids) doc.getText(id);
  Y.applyUpdate(doc, state);
  for (const id of doc.share.keys()) doc.getText(id);
  return doc;
}
