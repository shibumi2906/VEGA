import { randomUUID } from 'node:crypto';
import { productionBaseline } from '@vega/rendering';
import type { WorkScope } from '@vega/persistence';
import { Works } from './service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class Production {
  constructor(readonly works: Works) {}
  list(actor: Actor, scope: WorkScope) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope);
      return {
        items: (
          await c.query(
            'SELECT * FROM screenplay_production WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 ORDER BY created_at,id LIMIT 100',
            [scope.organizationId, scope.projectId, scope.workId, scope.branchId],
          )
        ).rows,
      };
    });
  }
  create(
    actor: Actor,
    scope: WorkScope,
    input: { revisionId: string; label: string; date: string; color: string },
  ) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope, true);
      if (
        !input.label?.trim() ||
        input.label.length > 100 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
        !['white', 'blue', 'pink', 'yellow', 'green'].includes(input.color)
      )
        throw new IdentityError(422, 'PRODUCTION_PROFILE_INVALID');
      const revision = await this.works.read(c, scope, input.revisionId),
        id = randomUUID();
      await c.query(
        'INSERT INTO screenplay_production(id,organization_id,project_id,work_id,branch_id,revision_id,baseline,label,revision_date,color,author_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [
          id,
          scope.organizationId,
          scope.projectId,
          scope.workId,
          scope.branchId,
          revision.id,
          JSON.stringify(productionBaseline(revision.nodes)),
          input.label,
          input.date,
          input.color,
          actor.userId,
        ],
      );
      return { id };
    });
  }
}
