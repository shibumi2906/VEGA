import { DockerScanner } from '../../assets/scanner.js';
import type { ProductionProfile } from '@vega/domain';
import type { PrintAdapter } from './pipeline.js';
/** Operator-configured, digest-pinned independent engines. No request can select an image/command. */
export class ContainerPrintAdapter implements PrintAdapter {
  readonly id: string;
  readonly builder: DockerScanner;
  readonly validator: DockerScanner;
  constructor(
    readonly builderImage: string,
    readonly validatorImage: string,
    readonly supported: readonly string[],
  ) {
    if (
      !/^[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}$/.test(builderImage) ||
      !/^[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}$/.test(validatorImage) ||
      builderImage.split('@')[1] === validatorImage.split('@')[1] ||
      !supported.length ||
      supported.some((s) => !['PDF/X-1a:2001', 'PDF/X-4:2010'].includes(s))
    )
      throw new Error('PRINT_ENGINE_CONFIGURATION');
    this.id = 'vega-container-print-1:' + builderImage + ':' + validatorImage;
    const limits = { memory: '512m', tmpfs: '/tmp:rw,noexec,nosuid,size=67108864', pids: '64' };
    this.builder = new DockerScanner(builderImage, 60000, 32 * 1024 * 1024, limits);
    this.validator = new DockerScanner(validatorImage, 60000, 1024 * 1024, limits);
  }
  async convert(bytes: Buffer, profile: ProductionProfile, icc: Buffer) {
    const out = await this.builder.run({
      operation: 'print_convert',
      bytes: bytes.toString('base64'),
      profile,
      icc: icc.toString('base64'),
    });
    if (typeof out.bytes !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(out.bytes))
      throw new Error('PRINT_BUILDER_FAILED');
    const result = Buffer.from(out.bytes, 'base64');
    if (!result.length || result.length > 16777216) throw new Error('PRINT_BUILDER_SIZE');
    return result;
  }
  async validate(bytes: Buffer, profile: ProductionProfile, icc: Buffer) {
    const out = await this.validator.run({
      operation: 'print_validate',
      bytes: bytes.toString('base64'),
      profile,
      icc: icc.toString('base64'),
    });
    for (const key of ['artifactHash', 'profileHash', 'iccHash'])
      if (typeof out[key] !== 'string' || !/^[a-f0-9]{64}$/.test(out[key] as string))
        throw new Error('PRINT_VALIDATOR_PROTOCOL');
    if (
      typeof out.validator !== 'string' ||
      !out.validator.trim() ||
      typeof out.standard !== 'string' ||
      typeof out.valid !== 'boolean' ||
      typeof out.fullConformance !== 'boolean'
    )
      throw new Error('PRINT_VALIDATOR_PROTOCOL');
    return {
      artifactHash: out.artifactHash as string,
      profileHash: out.profileHash as string,
      iccHash: out.iccHash as string,
      validator: this.validatorImage + '/' + out.validator,
      standard: out.standard,
      valid: out.valid,
      fullConformance: out.fullConformance,
    };
  }
}
