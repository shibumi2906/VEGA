import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
const root = fileURLToPath(new URL('../../', import.meta.url));
export class CheckFailure extends Error {
  constructor(
    readonly exitCode: number,
    label: string,
  ) {
    super('Check failed: ' + label);
  }
}
export async function runSteps(steps: readonly { label: string; args: string[] }[]): Promise<void> {
  const results: { label: string; exit_code: number; elapsed_ms: number }[] = [];
  try {
    for (const step of steps) {
      console.log('\nCHECK ' + step.label);
      const start = Date.now();
      const code = await new Promise<number>((accept, reject) => {
        const child = spawn(process.execPath, step.args, {
          cwd: root,
          stdio: 'inherit',
          windowsHide: true,
        });
        child.once('error', reject);
        child.once('exit', (value) => accept(value ?? 1));
      });
      results.push({ label: step.label, exit_code: code, elapsed_ms: Date.now() - start });
      if (code !== 0) throw new CheckFailure(code, step.label);
    }
  } finally {
    await mkdir(resolve(root, 'artifacts/quality'), { recursive: true });
    await writeFile(
      resolve(root, 'artifacts/quality/latest.json'),
      JSON.stringify({ local_only: true, results }, null, 2) + '\n',
    );
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: { 'probe-failure': { type: 'boolean' }, profile: { type: 'string', default: 'all' } },
  });
  const pnpm = (name: string) => ({ label: name, args: ['node_modules/pnpm/bin/pnpm.cjs', name] });
  const staticSteps = [
    'toolchain:check',
    'docs:check',
    'docs:test',
    'trace:check',
    'fixtures:check',
    'contracts:check',
    'lint',
    'format:check',
    'build',
    'typecheck',
    'fixtures:test',
    'test:collaboration',
    'test:http',
    'test:ai',
    'test:creative',
    'test:creative-ui',
    'test:creative-evolution',
    'test:admin-openai',
    'test:local-login',
    'test:server',
    'test:narrative',
    'test:i18n',
    'test:education-outputs',
    'test:package-policy',
    'test:webhooks',
    'test:production-placeholders',
    'test:production-preparation',
    'test:quality-runner',
  ];
  const integrationSteps = [
    'db:bootstrap',
    'test:database',
    'test:identity',
    'test:releases',
    'test:security',
    'test:tree',
  ];
  const profiles: Record<string, string[]> = {
    static: staticSteps,
    integration: integrationSteps,
    all: [...staticSteps, ...integrationSteps],
  };
  const selected = profiles[values.profile!];
  if (!selected) throw new Error('Unknown quality profile');
  const steps = values['probe-failure']
    ? [
        { label: 'intentional failing child', args: ['-e', 'process.exit(7)'] },
        { label: 'must not run', args: ['-e', "console.log('UNREACHABLE_AFTER_FAILURE')"] },
      ]
    : selected.map(pnpm);
  try {
    await runSteps(steps);
    console.log('\nPASS: requested local quality profile');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Quality failed');
    process.exitCode = error instanceof CheckFailure ? error.exitCode : 1;
  }
}
