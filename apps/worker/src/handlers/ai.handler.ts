import type { AiService, AiProvider, Actor, Job } from '@vega/application';
export function handleAi(service: AiService, provider: AiProvider, actor: Actor, job: Job) {
  return service.execute(
    actor,
    { id: job.id, workerId: job.lease_owner!, token: job.fencing_token },
    provider,
  );
}
