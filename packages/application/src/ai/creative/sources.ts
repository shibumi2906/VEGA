import { DockerScanner } from '../../assets/scanner.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import type { Projects } from '../../projects/service.js';

function hasControls(text: string, allowWhitespace = false) {
  for (const character of text) {
    if (character.charCodeAt(0) < 32 && !(allowWhitespace && '\n\r\t'.includes(character)))
      return true;
  }
  return false;
}

export class CreativeSources {
  constructor(
    readonly projects: Projects,
    readonly runner = new DockerScanner(
      'vega-converter:local',
      360000,
      2 * 1024 * 1024,
      {
        memory: '512m',
        tmpfs: '/tmp:rw,noexec,nosuid,size=100663296',
        pids: '64',
      },
      '2',
    ),
  ) {}
  async extract(
    actor: Actor,
    projectId: string,
    filename: string,
    base64: string,
    encoding = 'utf-8',
  ) {
    await this.projects.run(actor, async (c) => {
      await this.projects.loadActive(c, actor, projectId, 'works.write');
    });
    if (
      typeof filename !== 'string' ||
      !filename.trim() ||
      filename.length > 255 ||
      /[\\/]/.test(filename) ||
      hasControls(filename)
    )
      throw new IdentityError(422, 'SOURCE_FILENAME_INVALID');
    const format = filename.split('.').pop()?.toLowerCase();
    if (!format || !['docx', 'txt', 'md', 'pdf'].includes(format))
      throw new IdentityError(422, 'SOURCE_FORMAT_INVALID');
    if (
      typeof base64 !== 'string' ||
      !base64 ||
      base64.length > 22369624 ||
      base64.length % 4 !== 0 ||
      /[^A-Za-z0-9+/=]/.test(base64)
    )
      throw new IdentityError(422, 'SOURCE_SIZE_OR_ENCODING_INVALID');
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.toString('base64') !== base64)
      throw new IdentityError(422, 'SOURCE_SIZE_OR_ENCODING_INVALID');
    if (!bytes.length || bytes.length > 16 * 1024 * 1024)
      throw new IdentityError(422, 'SOURCE_SIZE_LIMIT');
    if (!['utf-8', 'utf-16le', 'windows-1251'].includes(encoding))
      throw new IdentityError(422, 'SOURCE_ENCODING_INVALID');
    let result: {
      text?: unknown;
      ocr?: unknown;
      warnings?: unknown;
      code?: unknown;
      rawText?: unknown;
      normalization?: unknown;
    };
    if (format === 'txt' || format === 'md') {
      let text: string;
      try {
        text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : encoding, {
          fatal: true,
        }).decode(bytes);
      } catch {
        throw new IdentityError(422, 'SOURCE_ENCODING_INVALID');
      }
      if (hasControls(text, true)) throw new IdentityError(422, 'SOURCE_TEXT_INVALID');
      result = { text: text.replace(/\r\n?/g, '\n'), ocr: false, warnings: [] };
    } else {
      if (
        (format === 'pdf' && bytes.subarray(0, 5).toString() !== '%PDF-') ||
        (format === 'docx' && bytes.subarray(0, 2).toString() !== 'PK')
      )
        throw new IdentityError(422, 'SOURCE_FORMAT_INVALID');
      result = await this.runner.run({
        operation: 'creative_source',
        format,
        bytes: base64,
        encoding,
      });
    }
    if (typeof result.text !== 'string') {
      const allowed = [
        'SOURCE_PAGE_LIMIT',
        'SOURCE_TEXT_LIMIT',
        'SOURCE_TEXT_EMPTY',
        'SOURCE_SIZE_LIMIT',
      ];
      throw new IdentityError(
        422,
        allowed.includes(String(result.code)) ? String(result.code) : 'SOURCE_EXTRACTION_FAILED',
      );
    }
    if (!result.text.trim()) throw new IdentityError(422, 'SOURCE_TEXT_EMPTY');
    if (result.text.length > 200000) throw new IdentityError(422, 'SOURCE_TEXT_LIMIT');
    const normalization = result.normalization as Record<string, unknown> | undefined;
    const normalized =
      typeof result.rawText === 'string' &&
      result.rawText.length <= 200000 &&
      normalization?.version === 1 &&
      ['removedLines', 'joinedLines', 'uncertainLines'].every(
        (key) =>
          Number.isSafeInteger(normalization[key]) &&
          (normalization[key] as number) >= 0 &&
          (normalization[key] as number) <= 10000,
      ) &&
      typeof normalization.rawFallback === 'boolean';
    return {
      filename,
      text: result.text,
      ocr: result.ocr === true,
      ...(normalized
        ? {
            rawText: result.rawText as string,
            normalization: {
              removedLines: normalization!.removedLines as number,
              joinedLines: normalization!.joinedLines as number,
              uncertainLines: normalization!.uncertainLines as number,
              rawFallback: normalization!.rawFallback as boolean,
            },
          }
        : {}),
      warnings: Array.isArray(result.warnings)
        ? result.warnings
            .filter((w): w is string => typeof w === 'string')
            .slice(0, 100)
            .map((w) => w.slice(0, 200))
        : [],
    };
  }
}
