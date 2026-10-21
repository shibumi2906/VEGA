import { IdentityError } from '../../identity/service.js';
import type { SeedInput } from './service.js';
export function normalizeGenerationSeed(input: Partial<SeedInput>): SeedInput {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !['synopsis', 'world', 'characters', 'inputs'].includes(k))
  )
    throw new IdentityError(422, 'GENERATION_SEED_INVALID');
  for (const key of ['synopsis', 'world', 'characters'] as const)
    if (input[key] !== undefined && (typeof input[key] !== 'string' || input[key]!.length > 100000))
      throw new IdentityError(422, 'GENERATION_SEED_INVALID');
  return {
    synopsis: input.synopsis ?? '',
    world: input.world ?? '',
    characters: input.characters ?? '',
    inputs: input.inputs ?? [],
  };
}
