import type { ScreenplayExports, Actor, Job } from '@vega/application';
export const handleExport = (exports: ScreenplayExports, actor: Actor, job: Job) =>
  exports.execute(actor, { id: job.id, workerId: job.lease_owner!, token: job.fencing_token });
