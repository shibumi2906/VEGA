import type { Collaboration, Actor } from '@vega/application';
import type { WorkScope } from '@vega/persistence';
/** The HTTP and WSS adapters share the same owner/fencing identity. */
export class SnapshotBarrier {
  constructor(readonly collaboration: Collaboration) {}
  save(actor: Actor, scope: WorkScope, input: Parameters<Collaboration['snapshot']>[2]) {
    return this.collaboration.snapshot(actor, scope, input);
  }
}
