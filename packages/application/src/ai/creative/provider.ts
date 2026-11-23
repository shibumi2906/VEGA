import type { CreativeGenerationInput } from '@vega/domain';
export interface CreativeResponse {
  responseId: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  complete: boolean;
  output: unknown;
}
export class CreativeProviderError extends Error {
  constructor(
    readonly code: string,
    readonly uncertain = false,
  ) {
    super(code);
  }
}
export interface CreativeProvider {
  count(input: CreativeGenerationInput): Promise<number>;
  generate(
    input: CreativeGenerationInput,
    maxOutputTokens: number,
    requestId: string,
  ): Promise<CreativeResponse>;
}
