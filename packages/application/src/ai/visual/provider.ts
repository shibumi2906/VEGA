export type GeminiImageTask = {
  prompt: string;
  mode: 'generate' | 'edit';
  size: '1K' | '2K';
  references: Buffer[];
};
export type GeminiImageResult = {
  bytes: Buffer | null;
  mimeType?: 'image/png' | 'image/jpeg';
  usage: { input: number; image: number; text: number; thinking: number };
  estimatedMicros: number;
  responseId: string | null;
  modelVersion: string | null;
};
export interface GeminiImageProvider {
  generate(task: GeminiImageTask): Promise<GeminiImageResult>;
}
export class GeminiRequestError extends Error {
  constructor(
    readonly code: string,
    readonly outcome: 'not-billed' | 'unknown',
  ) {
    super(code);
  }
}
