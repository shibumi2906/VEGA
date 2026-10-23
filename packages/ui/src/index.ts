export interface RelationRow {
  id: string;
  subject_label: string;
  object_label: string;
  predicate: string;
}
/** Both accessible table and graph consume this exact view model. */
export function relationRows(rows: RelationRow[], filter = '') {
  return rows.filter((r) =>
    (r.predicate + ' ' + r.subject_label + ' ' + r.object_label)
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
}

export * from './data-grid/navigation.js';
export * from './layout-controls/index.js';
