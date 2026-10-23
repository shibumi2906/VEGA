import { PendingDeletion } from '@vega/application';
/** Placeholder, deliberately not registered as an executable job. */
export const handlePendingDeletion = (): never => new PendingDeletion().purge();
