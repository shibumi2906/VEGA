import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyNarrativePackage, type NarrativePackage } from '../../packages/domain/dist/index.js';
export async function consumeNarrative(path: string) {
  const bytes = await readFile(path);
  if (bytes.length > 8000000) throw new Error('NARRATIVE_PACKAGE_SIZE');
  return verifyNarrativePackage(JSON.parse(bytes.toString('utf8')) as NarrativePackage);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: narrative-consumer.ts package.json');
    const result = await consumeNarrative(process.argv[2]!);
    console.log(
      JSON.stringify(
        {
          valid: true,
          schemaVersion: result.schemaVersion,
          manifest: result.manifest,
          paths: result.paths,
        },
        null,
        2,
      ),
    );
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}
