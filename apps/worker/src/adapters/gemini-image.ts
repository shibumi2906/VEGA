import {
  GeminiRequestError,
  type GeminiImageProvider,
  type GeminiImageResult,
  type GeminiImageTask,
} from '@vega/application';

const endpoint =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent';
const outputLimit = 16 * 1024 * 1024;
const unknown = (code: string) => new GeminiRequestError(code, 'unknown');

export class GeminiImages implements GeminiImageProvider {
  constructor(
    private readonly key: string,
    private readonly transport: typeof fetch = fetch,
  ) {}

  async generate(task: GeminiImageTask): Promise<GeminiImageResult> {
    if (!this.key.trim()) throw new GeminiRequestError('GEMINI_KEY_UNAVAILABLE', 'not-billed');
    if (
      !task.prompt.trim() ||
      task.prompt.length > 3000 ||
      !['1K', '2K'].includes(task.size) ||
      !['generate', 'edit'].includes(task.mode) ||
      (task.mode === 'edit' && !task.references.length) ||
      task.references.length > 3 ||
      task.references.reduce((n, bytes) => n + bytes.length, 0) > 8 * 1024 * 1024 ||
      task.references.some((bytes) => bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
    )
      throw new GeminiRequestError('GEMINI_REQUEST_INVALID', 'not-billed');
    try {
      const response = await this.transport(endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.key },
        signal: AbortSignal.timeout(90000),
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text:
                    task.mode === 'edit'
                      ? 'Edit the first image. Other images are visual references. ' + task.prompt
                      : (task.references.length
                          ? 'Generate a new illustration. Use the images as visual references. '
                          : 'Generate a new illustration. ') + task.prompt,
                },
                ...task.references.map((bytes) => ({
                  inlineData: { mimeType: 'image/png', data: bytes.toString('base64') },
                })),
              ],
            },
          ],
          generationConfig: {
            responseModalities: ['IMAGE'],
            imageConfig: { imageSize: task.size },
            maxOutputTokens: 4096,
          },
        }),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        throw new GeminiRequestError(
          'GEMINI_HTTP_' + response.status,
          [400, 401, 403, 404, 429].includes(response.status) ? 'not-billed' : 'unknown',
        );
      }
      const chunks: Buffer[] = [];
      let length = 0;
      const reader = response.body?.getReader();
      if (!reader) throw unknown('GEMINI_RESPONSE_EMPTY');
      try {
        for (;;) {
          const next = await reader.read();
          if (next.done) break;
          length += next.value.length;
          if (length > outputLimit) {
            void reader.cancel().catch(() => {});
            throw unknown('GEMINI_RESPONSE_TOO_LARGE');
          }
          chunks.push(Buffer.from(next.value));
        }
      } finally {
        reader.releaseLock();
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          thoughtsTokenCount?: number;
          candidatesTokensDetails?: { modality: string; tokenCount: number }[];
        };
        responseId?: string;
        modelVersion?: string;
        candidates?: {
          finishReason?: string;
          content?: {
            parts?: { thought?: boolean; inlineData?: { mimeType?: string; data?: string } }[];
          };
        }[];
      };
      const metadata = body.usageMetadata;
      const input = metadata?.promptTokenCount;
      const candidates = metadata?.candidatesTokenCount ?? 0;
      const thinking = metadata?.thoughtsTokenCount ?? 0;
      const details = metadata?.candidatesTokensDetails ?? [];
      if (
        input === undefined ||
        ![input, candidates, thinking, ...details.map((part) => part.tokenCount)].every(
          (n) => Number.isSafeInteger(n) && n >= 0,
        )
      )
        throw unknown('GEMINI_USAGE_UNAVAILABLE');
      const image = details
        .filter((part) => part.modality === 'IMAGE')
        .reduce((n, part) => n + part.tokenCount, 0);
      const output =
        body.candidates
          ?.filter((candidate) => candidate.finishReason === 'STOP')
          .flatMap((candidate) => candidate.content?.parts ?? [])
          .filter((part) => !part.thought && part.inlineData?.data) ?? [];
      if ((output.length && !image) || (candidates > 0 && !details.length) || image > candidates)
        throw unknown('GEMINI_USAGE_UNAVAILABLE');
      const part = output.length === 1 ? output[0]?.inlineData : undefined;
      const data = part?.data;
      const bytes =
        data && /^[A-Za-z0-9+/]+={0,2}$/.test(data) ? Buffer.from(data, 'base64') : null;
      const text = candidates - image;
      const png =
        part?.mimeType === 'image/png' &&
        bytes?.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
      const jpeg =
        part?.mimeType === 'image/jpeg' && bytes?.subarray(0, 3).toString('hex') === 'ffd8ff';
      return {
        bytes: png || jpeg ? bytes : null,
        ...(jpeg ? { mimeType: 'image/jpeg' as const } : {}),
        usage: { input, image, text, thinking },
        estimatedMicros: Math.ceil(0.5 * input + 60 * image + 3 * (text + thinking)),
        responseId: typeof body.responseId === 'string' ? body.responseId.slice(0, 200) : null,
        modelVersion:
          typeof body.modelVersion === 'string' ? body.modelVersion.slice(0, 200) : null,
      };
    } catch (error) {
      if (error instanceof GeminiRequestError) throw error;
      throw unknown('GEMINI_OUTCOME_UNKNOWN');
    }
  }
}
