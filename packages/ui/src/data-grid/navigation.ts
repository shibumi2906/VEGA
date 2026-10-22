/** Alt+arrows navigate editable table cells without replacing text selection keys. */
export function gridNavigate(event: {
  altKey: boolean;
  key: string;
  preventDefault: () => void;
  currentTarget: EventTarget | null;
  target: EventTarget | null;
}) {
  if (!event.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key))
    return;
  const table = event.currentTarget as HTMLElement,
    target = event.target as HTMLElement,
    cell = target.closest('[data-grid-cell]') as HTMLElement | null;
  if (!cell) return;
  const row = Number(cell.dataset.row),
    column = Number(cell.dataset.column),
    dr = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0,
    dc = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  const next = table.querySelector<HTMLElement>(
    `[data-row="${row + dr}"][data-column="${column + dc}"] input,[data-row="${row + dr}"][data-column="${column + dc}"] textarea,[data-row="${row + dr}"][data-column="${column + dc}"] button`,
  );
  if (next) {
    event.preventDefault();
    next.focus();
  }
}
