import type { CreativeInput } from '@vega/domain';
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
  count(input: CreativeInput): Promise<number>;
  generate(
    input: CreativeInput,
    maxOutputTokens: number,
    requestId: string,
  ): Promise<CreativeResponse>;
}
