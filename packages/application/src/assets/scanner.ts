import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { Actor } from '../identity/service.js';
import { IdentityError } from '../identity/service.js';
import { Assets, digest } from './service.js';
export interface ScannerPort {
  inspect(bytes: Buffer, mime: string): Promise<'clean' | 'rejected' | 'failed'>;
}
export class DockerScanner implements ScannerPort {
  constructor(
    readonly image = 'vega-converter:local',
    readonly timeoutMs = 10000,
    readonly maxOutputBytes = 4096,
    readonly limits = { memory: '64m', tmpfs: '/tmp:rw,noexec,nosuid,size=1048576', pids: '32' },
    readonly cpus = '0.5',
  ) {}
  run(request: Record<string, unknown>): Promise<Record<string, unknown>> {
    return new Promise((resolve) => {
      const name = 'vega-scan-' + randomUUID();
      let finished = false,
        output = '';
      const child = spawn(
        'docker',
        [
          'run',
          '--pull=never',
          '--rm',
          '--name',
          name,
          '--network',
          'none',
          '--read-only',
          '--memory',
          this.limits.memory,
          '--memory-swap',
          this.limits.memory,
          '--cpus',
          this.cpus,
          '--pids-limit',
          this.limits.pids,
          '--cap-drop',
          'ALL',
          '--security-opt',
          'no-new-privileges',
          '--user',
          '65532:65532',
          '--ulimit',
          'nofile=64:64',
          '--tmpfs',
          this.limits.tmpfs,
          '-i',
          this.image,
        ],
        { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
      );
      const finish = (result: Record<string, unknown>) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        resolve(result);
      };
      const timer = setTimeout(() => {
        const cleanup = spawn('docker', ['rm', '-f', name], { windowsHide: true, stdio: 'ignore' });
        cleanup.on('error', () => {});
        child.kill();
        finish({ state: 'failed' });
      }, this.timeoutMs);
      child.on('error', () => finish({ state: 'failed' }));
      child.stdin.on('error', () => {});
      child.stdout.on('data', (data: Buffer) => {
        output += data.toString('utf8');
        if (output.length > this.maxOutputBytes) child.kill();
      });
      child.on('exit', (code) => {
        try {
          finish(
            code === 0 ? (JSON.parse(output) as Record<string, unknown>) : { state: 'failed' },
          );
        } catch {
          finish({ state: 'failed' });
        }
      });
      child.stdin.end(JSON.stringify(request));
    });
  }
  async inspect(bytes: Buffer, mime: string) {
    const runner = ['video/mp4', 'audio/wav'].includes(mime)
      ? new DockerScanner('vega-media:local', 60000, 4096, {
          memory: '512m',
          tmpfs: '/tmp:rw,noexec,nosuid,size=67108864',
          pids: '64',
        })
      : this;
    const r = await runner.run({ operation: 'inspect', mime, bytes: bytes.toString('base64') });
    return r.state === 'clean' ? 'clean' : r.state === 'rejected' ? 'rejected' : 'failed';
  }
}
export class AssetScanner {
  constructor(
    readonly assets: Assets,
    readonly scanner: ScannerPort,
  ) {}
  async scan(actor: Actor, id: string) {
    const r = await this.assets.projects.run(actor, (c) => this.assets.load(c, actor, id, true));
    if (r.state !== 'quarantined' || !r.final_key)
      throw new IdentityError(409, 'SCAN_STATE_INVALID');
    const bytes = await this.assets.storage.get(r.final_key);
    const state =
      digest(bytes) !== r.expected_hash ? 'rejected' : await this.scanner.inspect(bytes, r.mime);
    return this.assets.projects.run(actor, async (c) => {
      const current = await this.assets.load(c, actor, id, true);
      if (current.state !== 'quarantined') return { id, state: current.state };
      await c.query('UPDATE asset_uploads SET state=$2 WHERE id=$1', [id, state]);
      return { id, state };
    });
  }
}
