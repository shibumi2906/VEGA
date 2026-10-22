import { DockerScanner } from '../../assets/scanner.js';
import type { SnapshotNode } from '@vega/domain';
export interface BookExportDocument {
  revisionId: string;
  hash: string;
  nodes: SnapshotNode[];
  resources: { versionId: string; mime: string; bytes: string }[];
}
export class BookRenderer {
  readonly runner = new DockerScanner('vega-converter:local', 30000, 24 * 1024 * 1024);
  async render(
    format: string,
    document: BookExportDocument,
  ): Promise<{ bytes: Buffer; toolchain: Record<string, unknown> }> {
    if (!['epub', 'docx'].includes(format)) throw new Error('BOOK_EXPORT_FORMAT_UNSUPPORTED');
    const result = await this.runner.run({
      operation: format === 'epub' ? 'render_book_epub' : 'render_book_docx',
      document,
    });
    if (typeof result.bytes !== 'string' || typeof result.toolchain !== 'string')
      throw new Error('BOOK_RENDER_FAILED');
    const bytes = Buffer.from(result.bytes, 'base64');
    if (bytes.subarray(0, 2).toString() !== 'PK') throw new Error('BOOK_RENDER_FAILED');
    return {
      bytes,
      toolchain: {
        renderer: result.toolchain,
        profile: format === 'epub' ? 'EPUB 3.3' : 'Book DOCX',
        accessibility: 'human review required',
      },
    };
  }
}
