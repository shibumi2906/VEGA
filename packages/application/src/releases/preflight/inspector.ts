import { DockerScanner } from '../../assets/scanner.js';
import type { ProductionProfile } from '@vega/domain';
import type { PdfInspection, PdfInspector } from './pipeline.js';
export class IndependentPdfInspector implements PdfInspector {
  constructor(
    readonly runner = new DockerScanner('vega-converter:local', 30000, 24 * 1024 * 1024),
  ) {}
  async inspect(bytes: Buffer, profile: ProductionProfile): Promise<PdfInspection> {
    const out = await this.runner.run({
      operation: 'release_pdf_inspect',
      bytes: bytes.toString('base64'),
      profile,
    });
    if (
      out.conformance !== 'structural-only' ||
      typeof out.artifactHash !== 'string' ||
      typeof out.inspector !== 'string' ||
      !Number.isInteger(out.pages) ||
      !Array.isArray(out.issues)
    )
      throw new Error('RELEASE_INSPECTION_FAILED');
    return out as unknown as PdfInspection;
  }
}
