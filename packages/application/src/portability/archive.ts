import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { canonicalJson } from '@vega/domain';
import { digest } from '../assets/service.js';
import { DockerScanner } from '../assets/scanner.js';
export const packageSections = [
  'canon',
  'works',
  'revisions',
  'dependencies',
  'profiles',
  'rights',
  'assets',
] as const;
export interface PackageManifest {
  schemaVersion: 'vega-portability-2';
  project: {
    id: string;
    name: string;
    rightsHolder: { kind: 'person' | 'organization'; name: string };
  };
  sections: Record<(typeof packageSections)[number], { count: number; paths: string[] }>;
  files: { path: string; size: number; sha256: string }[];
  exclusions: { scope: string; reason: string }[];
}
export interface PackageContents {
  manifest: PackageManifest;
  files: Record<string, Buffer>;
}
export class PortableArchive {
  readonly runner = new DockerScanner('vega-converter:local', 30000, 48 * 1024 * 1024, {
    memory: '256m',
    tmpfs: '/tmp:rw,noexec,nosuid,size=1048576',
    pids: '32',
  });
  async build(manifest: PackageManifest, files: Record<string, Buffer>, key: KeyObject) {
    const bytes = Buffer.from(canonicalJson(manifest)),
      pub = createPublicKey(key).export({ type: 'spki', format: 'pem' }).toString(),
      signature = {
        algorithm: 'Ed25519',
        publicKey: pub,
        signature: sign(null, bytes, key).toString('base64'),
      };
    const entries = {
        ...files,
        'manifest.json': bytes,
        'signature.json': Buffer.from(canonicalJson(signature)),
      },
      out = await this.runner.run({
        operation: 'package_build',
        files: Object.fromEntries(
          Object.entries(entries).map(([p, b]) => [p, b.toString('base64')]),
        ),
      });
    if (typeof out.bytes !== 'string') throw new Error('PACKAGE_BUILD_FAILED');
    return Buffer.from(out.bytes, 'base64');
  }
  async inspect(bytes: Buffer, trustedPublicKey: KeyObject): Promise<PackageContents> {
    const out = await this.runner.run({
      operation: 'package_inspect',
      bytes: bytes.toString('base64'),
    });
    if (!out.manifest || !out.files || typeof out.files !== 'object')
      throw new Error('PACKAGE_QUARANTINE_FAILED');
    const files = Object.fromEntries(
        Object.entries(out.files as Record<string, string>).map(([p, b]) => [
          p,
          Buffer.from(b, 'base64'),
        ]),
      ),
      manifest = out.manifest as PackageManifest,
      proof = JSON.parse(files['signature.json']!.toString('utf8'));
    if (
      proof.algorithm !== 'Ed25519' ||
      createPublicKey(proof.publicKey)
        .export({ type: 'spki', format: 'der' })
        .compare(trustedPublicKey.export({ type: 'spki', format: 'der' }) as Buffer) !== 0 ||
      !files['manifest.json']!.equals(Buffer.from(canonicalJson(manifest))) ||
      !verify(
        null,
        files['manifest.json']!,
        trustedPublicKey,
        Buffer.from(proof.signature, 'base64'),
      )
    )
      throw new Error('PACKAGE_SIGNATURE_INVALID');
    return { manifest, files };
  }
}
export class AgeEncryption {
  constructor(
    readonly executable = fileURLToPath(
      new URL('../../../../.tools/age/age/age.exe', import.meta.url),
    ),
    readonly executableSha256 = '2821a4ed191da07372acd302e5f6feae7a7985e285e1417765ebe74025af45f0',
  ) {}
  async run(args: string[], bytes: Buffer): Promise<Buffer> {
    if (digest(await readFile(this.executable)) !== this.executableSha256)
      throw new Error('PACKAGE_AGE_BINARY_HASH');
    return new Promise((accept, reject) => {
      const child = spawn(this.executable, args, {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'ignore'],
        }),
        chunks: Buffer[] = [];
      let length = 0,
        finished = false;
      const finish = (error?: Error) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          if (error) reject(error);
          else accept(Buffer.concat(chunks));
        },
        timer = setTimeout(() => {
          child.kill();
          finish(new Error('PACKAGE_AGE_TIMEOUT'));
        }, 30000);
      child.on('error', () => finish(new Error('PACKAGE_AGE_UNAVAILABLE')));
      child.stdin.on('error', () => {});
      child.stdout.on('data', (b: Buffer) => {
        length += b.length;
        if (length > 20 * 1024 * 1024) {
          child.kill();
          finish(new Error('PACKAGE_AGE_SIZE'));
        } else chunks.push(b);
      });
      child.on('close', (code) => finish(code === 0 ? undefined : new Error('PACKAGE_AGE_FAILED')));
      child.stdin.end(bytes);
    });
  }
  encrypt(bytes: Buffer, recipient: string) {
    if (!/^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/u.test(recipient))
      throw new Error('PACKAGE_RECIPIENT_INVALID');
    return this.run(['--encrypt', '--recipient', recipient], bytes);
  }
  decrypt(bytes: Buffer, identityFile: string) {
    return this.run(['--decrypt', '--identity', identityFile], bytes);
  }
}
export async function packageSigningKey() {
  return createPrivateKey(
    await readFile(
      fileURLToPath(new URL('../../../../var/dev/package-signing.pem', import.meta.url)),
    ),
  );
}

export async function trustedPackageSigner(fingerprint?: string) {
  const own = createPublicKey(await packageSigningKey());
  if (!fingerprint || digest(own.export({ type: 'spki', format: 'der' }) as Buffer) === fingerprint)
    return own;
  const records = JSON.parse(
    await readFile(
      fileURLToPath(new URL('../../../../var/dev/package-trusted-signers.json', import.meta.url)),
      'utf8',
    ),
  ) as string[];
  for (const pem of records) {
    const key = createPublicKey(pem);
    if (
      key.asymmetricKeyType === 'ed25519' &&
      digest(key.export({ type: 'spki', format: 'der' }) as Buffer) === fingerprint
    )
      return key;
  }
  throw new Error('PACKAGE_SIGNER_UNTRUSTED');
}
