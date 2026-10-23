import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
export function productionReadiness(manifest) {
  const missing = Object.entries(manifest.decisions)
    .filter(([, value]) => value === null || value === '')
    .map(([key]) => key);
  return {
    ready: false,
    status: 'NOT_READY',
    missing,
    reason:
      'Этапы145–153 требуют реализации и фактических проверок; заполнение решений само по себе не включает операции.',
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = JSON.parse(
    await readFile(
      new URL('../../infra/environments/pending-decisions.json', import.meta.url),
      'utf8',
    ),
  );
  console.log(JSON.stringify(productionReadiness(manifest), null, 2));
  process.exitCode = 2;
}
