import { directorTiming } from '@vega/domain';
import type { WorkScope } from '@vega/persistence';
import type { Actor } from '../../identity/service.js';
import { Director } from '../service.js';
export class DirectorTiming {
  constructor(readonly director: Director) {}
  async calculate(actor: Actor, scope: WorkScope, id?: string) {
    const row = await this.director.get(actor, scope, id);
    return { revisionId: row.document.revisionId, ...directorTiming(row.document) };
  }
}
