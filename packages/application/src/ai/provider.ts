import type { ModelRoute } from '@vega/domain';
export interface ProviderInput {
  requestId: string;
  route: ModelRoute;
  system: string;
  // No tools/callbacks in this port. Untrusted material cannot become instructions.
  content: { role: 'untrusted-source'; text: string }[];
  task: { sceneId?: string; heading?: string; targetWords?: number; seed?: string };
  maxUnits: number;
}
export interface ProviderOutput {
  json: string;
  units: number;
  requestId: string;
  modelId: string;
  modelVersion: string;
  fake: true;
  routeId: string;
  routeVersion: number;
  promptId: string;
  promptVersion: number;
}
export interface AiProvider {
  readonly id: 'fake';
  generate(input: ProviderInput, signal: AbortSignal): Promise<ProviderOutput>;
}
