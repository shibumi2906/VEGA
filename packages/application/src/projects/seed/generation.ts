import { IdentityError } from '../../identity/service.js';
import type { SeedInput } from './service.js';
import { normalizeShortFormBrief } from '@vega/domain';
export function normalizeGenerationSeed(input: Partial<SeedInput>): SeedInput {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some(
      (k) => !['synopsis', 'world', 'characters', 'inputs', 'brief'].includes(k),
    )
  )
    throw new IdentityError(422, 'GENERATION_SEED_INVALID');
  for (const key of ['synopsis', 'world', 'characters'] as const)
    if (input[key] !== undefined && (typeof input[key] !== 'string' || input[key]!.length > 100000))
      throw new IdentityError(422, 'GENERATION_SEED_INVALID');
  let brief;
  if (input.brief !== undefined) {
    try {
      brief = normalizeShortFormBrief(input.brief);
    } catch {
      throw new IdentityError(422, 'SHORT_FORM_BRIEF_INVALID');
    }
    if (!input.synopsis?.trim()) throw new IdentityError(422, 'SHORT_FORM_TOPIC_REQUIRED');
  }
  return {
    synopsis: input.synopsis ?? '',
    world: input.world ?? '',
    characters: input.characters ?? '',
    inputs: input.inputs ?? [],
    ...(brief ? { brief } : {}),
  };
}
