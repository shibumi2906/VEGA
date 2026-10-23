import { ui } from '@vega/i18n';
export function TranslationDiff({ before, after }: { before: string; after: string }) {
  let prefix = 0,
    suffix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix])
    prefix++;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  )
    suffix++;
  return (
    <p aria-label={ui('ui.aff4adbd6df5')} dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
      {before.slice(0, prefix)}
      <del>{before.slice(prefix, before.length - suffix)}</del>
      <ins>{after.slice(prefix, after.length - suffix)}</ins>
      {suffix ? before.slice(-suffix) : ''}
    </p>
  );
}
