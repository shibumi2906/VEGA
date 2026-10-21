import { canonicalJson, contentHash, type ModelRoute } from '@vega/domain';
import { IdentityError } from '../../identity/service.js';
import type { ProviderInput } from '../provider.js';
export interface ContextSource {
  id: string;
  kind: 'revision' | 'seed' | 'canon' | 'summary' | 'plan';
  version: string;
  hash: string;
  text: string;
  dataClass: 'public' | 'internal' | 'confidential';
  state: 'active' | 'rejected';
  summaryOf?: { id: string; version: string; hash: string }[];
}
export interface AiPolicy {
  version: number;
  allowedRoutes: string[];
  allowedProviders: string[];
  regions: string[];
  dataClasses: string[];
  externalTransmission: boolean;
}
export function localPolicy(routes: string[]): AiPolicy {
  return {
    version: 1,
    allowedRoutes: routes,
    allowedProviders: ['fake'],
    regions: ['local'],
    dataClasses: ['public', 'internal', 'confidential'],
    externalTransmission: false,
  };
}
export function buildContext(sources: ContextSource[], route: ModelRoute, policy: AiPolicy) {
  if (
    policy.externalTransmission ||
    route.model.provider !== 'fake' ||
    route.model.region !== 'local' ||
    !policy.allowedRoutes.includes(route.id) ||
    !policy.allowedProviders.includes(route.model.provider) ||
    !policy.regions.includes(route.model.region)
  )
    throw new IdentityError(403, 'AI_PROVIDER_POLICY_DENIED');
  if (sources.length > 1000 || new Set(sources.map((s) => s.id)).size !== sources.length)
    throw new IdentityError(422, 'AI_CONTEXT_INVALID');
  const included = sources.filter((s) => s.state !== 'rejected'),
    byId = new Map(included.map((s) => [s.id, s]));
  for (const source of included) {
    if (
      !source.version ||
      !/^[0-9a-f]{64}$/.test(source.hash) ||
      typeof source.text !== 'string' ||
      !policy.dataClasses.includes(source.dataClass) ||
      !route.model.dataClasses.includes(source.dataClass)
    )
      throw new IdentityError(403, 'AI_DATA_POLICY_DENIED');
    if (
      source.kind === 'summary' &&
      (!source.summaryOf?.length ||
        source.summaryOf.some((ref) => {
          const actual = byId.get(ref.id);
          return !actual || actual.version !== ref.version || actual.hash !== ref.hash;
        }))
    )
      throw new IdentityError(409, 'AI_SUMMARY_STALE');
  }
  if (included.reduce((n, s) => n + s.text.length, 0) > 1000000)
    throw new IdentityError(422, 'AI_CONTEXT_LIMIT');
  const manifest = {
    schemaVersion: 1,
    policyVersion: policy.version,
    sources: included
      .map(({ id, kind, version, hash, dataClass, summaryOf }) => ({
        id,
        kind,
        version,
        hash,
        dataClass,
        ...(summaryOf ? { summaryOf } : {}),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    excluded: sources
      .filter((s) => s.state === 'rejected')
      .map((s) => ({ id: s.id, reason: 'rejected' })),
  };
  return {
    manifest,
    hash: contentHash(canonicalJson(manifest)),
    system: route.prompt.system,
    content: included.map((s) => ({ role: 'untrusted-source' as const, text: s.text })),
  } satisfies {
    manifest: unknown;
    hash: string;
    system: string;
    content: ProviderInput['content'];
  };
}
