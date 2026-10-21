export const actions = [
  'projects.create',
  'projects.read',
  'projects.manage',
  'access.manage',
  'works.read',
  'works.write',
  'works.export',
  'ai.run',
  'works.approve',
  'audit.read',
] as const;
export type Action = (typeof actions)[number];
export interface Scope {
  organizationId: string;
  projectId?: string;
  workId?: string;
  module?: string;
}
export interface Principal {
  kind: 'user' | 'service';
  id: string;
  organizationId: string;
  keyScopes?: readonly { action: string; projectId: string }[];
}
export interface Grant {
  principalKind: 'user' | 'service';
  principalId: string;
  action: Action;
  effect: 'allow' | 'deny';
  scope: Scope;
  expiresAt: Date | null;
}
export function allowed(
  principal: Principal,
  action: string,
  target: Scope,
  grants: readonly Grant[],
  now: Date,
): boolean {
  if (
    !(actions as readonly string[]).includes(action) ||
    principal.organizationId !== target.organizationId
  )
    return false;
  if (
    principal.kind === 'service' &&
    (action === 'works.approve' ||
      !principal.keyScopes?.some(
        (scope) => scope.action === action && scope.projectId === target.projectId,
      ))
  )
    return false;
  const matches = grants.filter(
    (grant) =>
      grant.principalKind === principal.kind &&
      grant.principalId === principal.id &&
      grant.action === action &&
      grant.scope.organizationId === target.organizationId &&
      (grant.expiresAt === null || grant.expiresAt > now) &&
      (['projectId', 'workId', 'module'] as const).every(
        (key) => grant.scope[key] === undefined || grant.scope[key] === target[key],
      ),
  );
  return (
    matches.some((grant) => grant.effect === 'allow') &&
    !matches.some((grant) => grant.effect === 'deny')
  );
}
