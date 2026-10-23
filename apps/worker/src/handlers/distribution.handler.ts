import type { Actor, Distribution, Lease } from '@vega/application';
export const handleDistribution = (service: Distribution, actor: Actor, lease: Lease) =>
  service.execute(actor, lease);
