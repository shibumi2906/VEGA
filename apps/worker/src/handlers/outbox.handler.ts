import type { Actor, Events } from '@vega/application';
export const handleOutbox = (events: Events, actor: Actor) =>
  events.dispatch(actor, async (event) => {
    const result = await events.consume(actor, event);
    if (result.outcome === 'gap') throw new Error('EVENT_GAP_RETRY');
  });
