export interface LicenseTerms {
  holder: { kind: 'person' | 'organization'; name: string };
  territories: string[];
  channels: string[];
  ai: boolean;
  validFrom: string;
  validUntil: string;
  basis: 'owned' | 'licensed';
}
export interface UsageContext {
  territory: string;
  channel: string;
  ai: boolean;
  at: string;
}
export function validateLicense(t: LicenseTerms) {
  if (
    !t ||
    !['person', 'organization'].includes(t.holder?.kind) ||
    !t.holder.name?.trim() ||
    t.holder.name.length > 300 ||
    !['owned', 'licensed'].includes(t.basis) ||
    !Array.isArray(t.territories) ||
    !t.territories.length ||
    !Array.isArray(t.channels) ||
    !t.channels.length ||
    [...t.channels, ...t.territories].some(
      (x) => typeof x !== 'string' || !x.trim() || x.length > 100,
    ) ||
    typeof t.ai !== 'boolean' ||
    !Number.isFinite(Date.parse(t.validFrom)) ||
    !Number.isFinite(Date.parse(t.validUntil)) ||
    Date.parse(t.validFrom) >= Date.parse(t.validUntil)
  )
    throw new Error('LICENSE_INVALID');
}
export function rightsBlockers(t: LicenseTerms | null, usage: UsageContext) {
  if (!t) return ['RIGHTS_UNKNOWN'];
  const blockers: string[] = [];
  const at = Date.parse(usage.at);
  if (!Number.isFinite(at) || at < Date.parse(t.validFrom) || at >= Date.parse(t.validUntil))
    blockers.push('LICENSE_EXPIRED_OR_NOT_STARTED');
  if (!t.territories.includes('*') && !t.territories.includes(usage.territory))
    blockers.push('TERRITORY_RESTRICTED');
  if (!t.channels.includes('*') && !t.channels.includes(usage.channel))
    blockers.push('CHANNEL_RESTRICTED');
  if (usage.ai && !t.ai) blockers.push('AI_USE_RESTRICTED');
  return blockers;
}
