import type { Actor, Releases, Lease } from '@vega/application';
export const handleReleaseBuild = (service: Releases, actor: Actor, lease: Lease) =>
  service.execute(actor, lease);
