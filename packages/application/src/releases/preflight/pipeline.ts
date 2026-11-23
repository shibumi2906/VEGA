import { digest } from '../../assets/service.js';
import {
  canonicalJson,
  contentHash,
  productionProfileIssues,
  type ProductionProfile,
} from '@vega/domain';

export interface ReleaseIssue {
  code: string;
  severity: 'blocker' | 'warning';
  location: string;
  expected: string;
  actual: string;
  fix: string;
}
export const releaseIssue = (
  code: string,
  location: string,
  expected: string,
  actual: string,
  fix: string,
): ReleaseIssue => ({ code, severity: 'blocker', location, expected, actual, fix });
export interface PdfInspection {
  artifactHash: string;
  inspector: string;
  pages: number;
  issues: ReleaseIssue[];
  // Structural inspection is deliberately distinct from full ISO conformance.
  conformance: 'structural-only';
}
export interface PdfInspector {
  inspect(bytes: Buffer, profile: ProductionProfile): Promise<PdfInspection>;
}
export interface PrintAdapter {
  readonly id: string;
  readonly supported: readonly string[];
  convert(bytes: Buffer, profile: ProductionProfile, icc: Buffer): Promise<Buffer>;
  validate(
    bytes: Buffer,
    profile: ProductionProfile,
    icc: Buffer,
  ): Promise<{
    artifactHash: string;
    profileHash: string;
    iccHash: string;
    validator: string;
    standard: string;
    valid: boolean;
    fullConformance: boolean;
  }>;
}
export class ReleasePipeline {
  constructor(
    readonly inspector: PdfInspector,
    readonly print?: PrintAdapter,
  ) {}
  capabilities() {
    return { digital: true, print: this.print?.supported ?? [], printerApprovalRequired: true };
  }
  async build(input: Buffer, profile: ProductionProfile, icc?: Buffer) {
    const profileHash = contentHash(canonicalJson(profile)),
      issues = productionProfileIssues(profile).issues.map((key) =>
        releaseIssue(
          'PROFILE_INVALID',
          'profile.' + key,
          'Заданное допустимое значение',
          'Не задано или недопустимо',
          'Исправить профиль и повторить проверку',
        ),
      );
    let bytes: Buffer = Buffer.from(input);
    let printValidated = false;
    if (profile.kind === 'media' || profile.digitalImage)
      issues.push(
        releaseIssue(
          profile.digitalImage ? 'DIGITAL_IMAGE_PROFILE_REQUIRES_IMAGE' : 'MEDIA_PDF_UNSUPPORTED',
          'profile.kind',
          'digital или print',
          'media',
          'Выбрать профиль PDF',
        ),
      );
    if (profile.kind === 'print') {
      if (
        !icc ||
        digest(icc) !== profile.icc.sha256 ||
        icc.length < 128 ||
        icc.subarray(36, 40).toString('ascii') !== 'acsp' ||
        icc.readUInt32BE(0) !== icc.length
      )
        issues.push(
          releaseIssue(
            'ICC_BYTES_INVALID',
            'profile.icc',
            'ICC с совпадающим SHA-256 и корректным заголовком',
            'Отсутствует или повреждён',
            'Загрузить разрешённый ICC типографии',
          ),
        );
      if (!this.print || !this.print.supported.includes(profile.pdfX ?? ''))
        issues.push(
          releaseIssue(
            'PDFX_ADAPTER_UNAVAILABLE',
            'profile.pdfX',
            'Builder и независимый полный validator выбранного PDF/X',
            'Адаптер не настроен',
            'Администратор должен настроить и проверить адаптер',
          ),
        );
      if (!issues.length && icc && this.print) {
        bytes = await this.print.convert(bytes, profile, icc);
        if (!bytes.length || bytes.length > 16777216)
          throw new Error('RELEASE_ARTIFACT_SIZE_LIMIT');
        const proof = await this.print.validate(bytes, profile, icc);
        printValidated =
          proof.valid &&
          proof.fullConformance &&
          proof.artifactHash === digest(bytes) &&
          proof.profileHash === profileHash &&
          proof.iccHash === digest(icc) &&
          proof.standard === profile.pdfX &&
          !!proof.validator;
        if (!printValidated)
          issues.push(
            releaseIssue(
              'PDFX_VALIDATION_FAILED',
              'artifact',
              'Полный протокол на точные bytes/profile/ICC',
              'Несовпадение или ошибка validator',
              'Исправить файл и повторить независимую проверку',
            ),
          );
      }
    }
    const inspection = await this.inspector.inspect(bytes, profile);
    if (inspection.artifactHash !== digest(bytes))
      throw new Error('RELEASE_INSPECTION_HASH_MISMATCH');
    issues.push(...inspection.issues);
    return {
      bytes,
      profileHash,
      artifactHash: digest(bytes),
      inspection,
      issues,
      ready: !issues.some((i) => i.severity === 'blocker'),
      printValidated,
    };
  }
}
