import { createHash } from 'node:crypto';
import type { AiProvider, ProviderInput, ProviderOutput } from '@vega/application';
export type FakeBehavior =
  'valid' | 'invalid-json' | 'invalid-schema' | 'timeout' | 'late' | 'invalid-once';
export class FakeProvider implements AiProvider {
  readonly id = 'fake' as const;
  calls: ProviderInput[] = [];
  constructor(readonly behavior: FakeBehavior = 'valid') {}
  async generate(input: ProviderInput, signal: AbortSignal): Promise<ProviderOutput> {
    this.calls.push(structuredClone(input));
    if (this.behavior === 'timeout') {
      await new Promise((_resolve, reject) => {
        if (signal.aborted) reject(new Error('TIMEOUT'));
        else signal.addEventListener('abort', () => reject(new Error('TIMEOUT')), { once: true });
      });
    }
    if (this.behavior === 'late') await new Promise((r) => setTimeout(r, 100));
    const token = createHash('sha256').update(JSON.stringify(input.task)).digest('hex').slice(0, 8);
    let bookSentence: string | undefined;
    if (input.task.seed?.includes('"format":"book"')) {
      const seed = JSON.parse(input.task.seed);
      bookSentence =
        seed.style.pov === 'first'
          ? seed.style.tense === 'present'
            ? 'I watch the signal; I wonder what it means. '
            : 'I watched the signal; I wondered what it meant. '
          : seed.style.tense === 'present'
            ? 'The keeper watches the signal, wondering what it means. '
            : 'The keeper watched the signal, wondering what it meant. ';
    }
    const sentence =
      bookSentence ??
      (input.task.seed?.includes('"format":"shorts"')
        ? 'Look: a signal. The choice reveals its consequence. '
        : input.task.seed?.includes('"format":"vertical"')
          ? 'A signal interrupts the keeper. Who sent it? '
          : input.task.seed?.includes('"format":"series"')
            ? 'The keeper recalls the earlier choice; another episode begins. '
            : 'The keeper examines the light and makes a choice. ');
    const text = sentence.repeat(Math.ceil((input.task.targetWords ?? 40) / 10));
    const value = {
      schemaVersion: 1,
      sceneId: input.task.sceneId ?? 'rewrite',
      heading: input.task.heading ?? 'INT. LIGHTHOUSE - DAY',
      text,
      assumptions: ['Synthetic generated proposal ' + token],
    };
    const invalid =
      this.behavior === 'invalid-json' ||
      (this.behavior === 'invalid-once' && this.calls.length === 1);
    return {
      json: invalid ? '{broken' : this.behavior === 'invalid-schema' ? '{}' : JSON.stringify(value),
      units: Math.min(input.maxUnits, Math.ceil(text.length / 4)),
      requestId: input.requestId,
      modelId: input.route.model.id,
      modelVersion: input.route.model.version,
      fake: true,
      routeId: input.route.id,
      routeVersion: input.route.version,
      promptId: input.route.prompt.id,
      promptVersion: input.route.prompt.version,
    };
  }
}
