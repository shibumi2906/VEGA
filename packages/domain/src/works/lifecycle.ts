import { workStates } from './index.js';
export type WorkState = (typeof workStates)[number];
export function workTransition(
  from: WorkState,
  to: WorkState,
): { newDraft: boolean; approval: boolean } {
  const graph: Record<WorkState, readonly WorkState[]> = {
    working: ['editing'],
    editing: ['working', 'approved'],
    approved: ['working', 'release_preparation'],
    release_preparation: ['working', 'released'],
    released: ['working', 'archived'],
    archived: ['working'],
  };
  if (!graph[from]?.includes(to)) throw new Error('WORK_TRANSITION_INVALID');
  return { newDraft: to === 'working' && from !== 'editing', approval: to === 'approved' };
}
