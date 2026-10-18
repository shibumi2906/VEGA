import type { Actor, Jobs, Job } from '@vega/application';
export async function handleSafeJob(jobs: Jobs, actor: Actor, job: Job) {
  const lease = { id: job.id, workerId: job.lease_owner!, token: job.fencing_token };
  const current = await jobs.get(actor, job.id);
  for (let i = current.steps.length; i < job.input.items.length; i++) {
    await jobs.heartbeat(actor, lease);
    await jobs.step(actor, lease, i);
  }
  return jobs.complete(actor, lease);
}
