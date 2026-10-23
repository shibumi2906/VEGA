import type { Actor, TranslationJobs, Lease } from '@vega/application';
export const handleLocalization = (
  service: TranslationJobs,
  actor: Actor,
  lease: Lease,
): Promise<unknown> => service.execute(actor, lease);
