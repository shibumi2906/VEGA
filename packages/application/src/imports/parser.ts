import { DockerScanner } from '../assets/scanner.js';
import type { ImportParser, ImportResult } from './contract.js';
export class DockerImportParser implements ImportParser {
  async sourcePage(bytes: Buffer, page: number): Promise<string> {
    const result = await this.runner.run({
      operation: 'source_page',
      bytes: bytes.toString('base64'),
      page,
    });
    if (
      typeof result.image !== 'string' ||
      result.image.length > 6 * 1024 * 1024 ||
      !Buffer.from(result.image, 'base64')
        .subarray(0, 8)
        .equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    )
      throw new Error('IMPORT_SOURCE_PAGE_FAILED');
    return 'data:image/png;base64,' + result.image;
  }
  constructor(
    readonly runner = new DockerScanner('vega-converter:local', 45000, 8 * 1024 * 1024, {
      memory: '512m',
      tmpfs: '/tmp:rw,noexec,nosuid,size=100663296',
      pids: '64',
    }),
  ) {}
  async parse(format: string, bytes: Buffer, encoding: string): Promise<ImportResult> {
    const result = await this.runner.run({
      operation: 'import',
      format,
      bytes: bytes.toString('base64'),
      encoding,
    });
    if (!result.parserVersion) throw new Error('IMPORT_PARSE_FAILED');
    return result as unknown as ImportResult;
  }
}
