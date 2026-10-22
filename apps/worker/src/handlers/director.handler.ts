import type { DirectorGeneration, Actor, Job } from '@vega/application';
export const handleDirector = (
  service: DirectorGeneration,
  actor: Actor,
  job: Job,
): Promise<unknown> =>
  service.execute(actor, { id: job.id, workerId: job.lease_owner!, token: job.fencing_token });
