import { randomUUID } from 'node:crypto';
import { resolveRoute } from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { Projects } from '../../projects/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export function moneyMicros(value: unknown, currency: unknown): bigint {
  if (currency !== 'USD' || typeof value !== 'string' || !/^(0|[1-9][0-9]{0,14})$/.test(value))
    throw new IdentityError(422, 'MONEY_INVALID');
  return BigInt(value);
}
export class AiBudget {
  constructor(readonly projects: Projects) {}
  configure(actor: Actor, projectId: string, limit: string, currency: string) {
    const amount = moneyMicros(limit, currency);
    return this.projects.run(actor, async (c) => {
      await this.projects.identity.requireAdministrator(actor, c);
      await this.projects.load(c, actor, projectId, 'projects.manage', true);
      const prior = (
        await c.query(
          'SELECT * FROM ai_budgets WHERE organization_id=$1 AND project_id=$2 FOR UPDATE',
          [actor.organizationId, projectId],
        )
      ).rows[0];
      if (prior && BigInt(prior.reserved_micros) + BigInt(prior.spent_micros) > amount)
        throw new IdentityError(409, 'BUDGET_BELOW_COMMITTED');
      await c.query(
        'INSERT INTO ai_budgets(organization_id,project_id,currency,limit_micros) VALUES($1,$2,$3,$4) ON CONFLICT(organization_id,project_id) DO UPDATE SET limit_micros=$4,version=ai_budgets.version+1',
        [actor.organizationId, projectId, currency, amount.toString()],
      );
      return { currency, limitMicros: amount.toString() };
    });
  }
  quote(
    actor: Actor,
    projectId: string,
    routeId: string,
    capability: string,
    maxUnits: number,
    chunks = 1,
  ) {
    const route = resolveRoute(routeId, capability);
    if (
      !Number.isSafeInteger(maxUnits) ||
      maxUnits < 1 ||
      maxUnits > route.maxUnits ||
      !Number.isInteger(chunks) ||
      chunks < 1 ||
      chunks > 100
    )
      throw new IdentityError(422, 'AI_QUOTE_INVALID');
    const max =
      BigInt(maxUnits) *
      BigInt(chunks) *
      BigInt(route.maxRetries + 1) *
      BigInt(route.price.microsPerUnit);
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.write');
      await this.projects.load(c, actor, projectId, 'ai.run');
      const id = randomUUID();
      await c.query(
        'INSERT INTO ai_quotes(id,organization_id,project_id,route,max_units,chunks,max_micros,currency) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          actor.organizationId,
          projectId,
          JSON.stringify(route),
          maxUnits,
          chunks,
          max.toString(),
          route.price.currency,
        ],
      );
      return {
        id,
        maxMicros: max.toString(),
        currency: route.price.currency,
        maxUnits,
        chunks,
        maxAttempts: route.maxRetries + 1,
        route,
        fake: route.model.fake,
      };
    });
  }
  async reserveIn(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    quoteId: string,
    id = randomUUID(),
  ) {
    await this.projects.load(c, actor, projectId, 'works.write');
    await this.projects.load(c, actor, projectId, 'ai.run');
    const quote = (
      await c.query(
        'SELECT * FROM ai_quotes WHERE organization_id=$1 AND project_id=$2 AND id=$3 AND expires_at>clock_timestamp()',
        [actor.organizationId, projectId, quoteId],
      )
    ).rows[0];
    if (!quote) throw new IdentityError(409, 'AI_QUOTE_EXPIRED');
    if (this.projects.identity.config.localWorkspace && quote.route.model.provider === 'gemini') {
      await c.query(
        "INSERT INTO ai_budgets(organization_id,project_id,currency,limit_micros) VALUES($1,$2,'USD',1250000) ON CONFLICT(organization_id,project_id) DO NOTHING",
        [actor.organizationId, projectId],
      );
    }
    const account = (
      await c.query(
        'SELECT * FROM ai_budgets WHERE organization_id=$1 AND project_id=$2 FOR UPDATE',
        [actor.organizationId, projectId],
      )
    ).rows[0];
    if (
      !account ||
      BigInt(account.spent_micros) + BigInt(account.reserved_micros) + BigInt(quote.max_micros) >
        BigInt(account.limit_micros)
    )
      throw new IdentityError(409, 'AI_BUDGET_LIMIT');
    await c.query(
      "INSERT INTO ai_reservations(id,organization_id,project_id,quote_id,amount_micros,state) VALUES($1,$2,$3,$4,$5,'held')",
      [id, actor.organizationId, projectId, quoteId, quote.max_micros],
    );
    await c.query(
      'UPDATE ai_budgets SET reserved_micros=reserved_micros+$3,version=version+1 WHERE organization_id=$1 AND project_id=$2',
      [actor.organizationId, projectId, quote.max_micros],
    );
    await this.entry(c, actor, projectId, id, 'reserve', quote.max_micros);
    return { id, quote };
  }
  reserve(actor: Actor, projectId: string, quoteId: string) {
    return this.projects.run(actor, (c) => this.reserveIn(c, actor, projectId, quoteId));
  }
  async entry(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    id: string,
    kind: string,
    micros: string,
  ) {
    await c.query(
      "INSERT INTO ai_money_entries(organization_id,project_id,reservation_id,kind,micros,currency) VALUES($1,$2,$3,$4,$5,'USD')",
      [actor.organizationId, projectId, id, kind, micros],
    );
  }
  async finishIn(
    c: PoolClient,
    actor: Actor,
    id: string,
    kind: 'settle' | 'release' | 'unknown' | 'compensate' | 'reconcile',
    actual = '0',
    usageId: string | null = null,
  ) {
    const amount = moneyMicros(actual, 'USD');
    const hint = (
      await c.query('SELECT project_id FROM ai_reservations WHERE organization_id=$1 AND id=$2', [
        actor.organizationId,
        id,
      ])
    ).rows[0];
    if (!hint) throw new IdentityError(404, 'AI_RESERVATION_NOT_FOUND');
    await this.projects.load(c, actor, hint.project_id, 'works.write');
    await c.query(
      'SELECT 1 FROM ai_budgets WHERE organization_id=$1 AND project_id=$2 FOR UPDATE',
      [actor.organizationId, hint.project_id],
    );
    const r = (await c.query('SELECT * FROM ai_reservations WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (kind === 'unknown') {
      if (r.state === 'unknown') return { state: r.state };
      if (r.state !== 'held') throw new IdentityError(409, 'AI_RESERVATION_TERMINAL');
      await c.query("UPDATE ai_reservations SET state='unknown' WHERE id=$1", [id]);
      await this.entry(c, actor, r.project_id, id, kind, '0');
      return { state: 'unknown' };
    }
    if (
      kind === 'settle' &&
      r.state === 'settled' &&
      r.usage_id === usageId &&
      BigInt(r.actual_micros) === amount
    )
      return { state: r.state };
    if (
      (kind === 'release' && r.state === 'released') ||
      (kind === 'compensate' && r.state === 'compensated')
    )
      return { state: r.state };
    if (kind === 'compensate') {
      if (r.state !== 'settled') throw new IdentityError(409, 'AI_RESERVATION_TERMINAL');
      await c.query(
        'UPDATE ai_budgets SET spent_micros=spent_micros-$3,version=version+1 WHERE organization_id=$1 AND project_id=$2',
        [actor.organizationId, r.project_id, r.actual_micros],
      );
      await c.query("UPDATE ai_reservations SET state='compensated' WHERE id=$1", [id]);
      await this.entry(c, actor, r.project_id, id, kind, r.actual_micros);
      return { state: 'compensated' };
    }
    if (
      (kind === 'reconcile' ? r.state !== 'unknown' : r.state !== 'held') ||
      amount > BigInt(r.amount_micros) ||
      ((kind === 'settle' || kind === 'reconcile') && !usageId)
    )
      throw new IdentityError(409, 'AI_RESERVATION_TERMINAL');
    if (usageId) {
      const duplicate = await c.query(
        'SELECT id FROM ai_reservations WHERE organization_id=$1 AND usage_id=$2',
        [actor.organizationId, usageId],
      );
      if (duplicate.rowCount) throw new IdentityError(409, 'AI_USAGE_DUPLICATE');
    }
    const state = kind === 'release' ? 'released' : 'settled';
    await c.query(
      'UPDATE ai_budgets SET reserved_micros=reserved_micros-$3,spent_micros=spent_micros+$4,version=version+1 WHERE organization_id=$1 AND project_id=$2',
      [actor.organizationId, r.project_id, r.amount_micros, amount.toString()],
    );
    await c.query('UPDATE ai_reservations SET state=$2,actual_micros=$3,usage_id=$4 WHERE id=$1', [
      id,
      state,
      amount.toString(),
      usageId,
    ]);
    await this.entry(c, actor, r.project_id, id, kind, amount.toString());
    return { state };
  }
  finish(
    actor: Actor,
    id: string,
    kind: Parameters<AiBudget['finishIn']>[3],
    actual = '0',
    usageId: string | null = null,
  ) {
    return this.projects.run(actor, async (c) => {
      if (kind === 'reconcile' || kind === 'compensate')
        await this.projects.identity.requireAdministrator(actor, c);
      return this.finishIn(c, actor, id, kind, actual, usageId);
    });
  }
  view(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      return {
        account:
          (
            await c.query('SELECT * FROM ai_budgets WHERE organization_id=$1 AND project_id=$2', [
              actor.organizationId,
              projectId,
            ])
          ).rows[0] ?? null,
        entries: (
          await c.query(
            'SELECT * FROM ai_money_entries WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at,id LIMIT 100',
            [actor.organizationId, projectId],
          )
        ).rows,
      };
    });
  }
}
