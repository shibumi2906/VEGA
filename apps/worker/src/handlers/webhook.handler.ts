import type { Actor, Webhooks } from '@vega/application';
export const handleWebhook = (service: Webhooks, actor: Actor, projectId: string) =>
  service.dispatchOne(actor, projectId);
