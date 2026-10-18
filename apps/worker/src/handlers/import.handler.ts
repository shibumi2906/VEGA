import type { AssetScanner, Actor } from '@vega/application';
export const handleImport = (scanner: AssetScanner, actor: Actor, uploadId: string) =>
  scanner.scan(actor, uploadId);
