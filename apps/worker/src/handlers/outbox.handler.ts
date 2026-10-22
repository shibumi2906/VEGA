import type { Actor, Events, ImpactAnalysis } from '@vega/application';
export const handleOutbox = (events: Events, actor: Actor, impact?: ImpactAnalysis) =>
  events.dispatch(actor, async (event) => {
    const result = await events.consume(actor, event);
    if (impact) await impact.consume(actor, event);
    if (result.outcome === 'gap') throw new Error('EVENT_GAP_RETRY');
  });
