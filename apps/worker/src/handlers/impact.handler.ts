import type { ImpactAnalysis, Actor } from '@vega/application';
type EventEnvelope = Parameters<ImpactAnalysis['consume']>[1];
export const handleImpact = (service: ImpactAnalysis, actor: Actor, event: EventEnvelope) =>
  service.consume(actor, event);
