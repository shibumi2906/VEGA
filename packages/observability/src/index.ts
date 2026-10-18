import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
export interface OperationContext {
  correlationId: string;
}
const storage = new AsyncLocalStorage<OperationContext>();
export function withOperation<T>(context: OperationContext, work: () => T): T {
  return storage.run(context, work);
}
export function currentOperation(): OperationContext | undefined {
  return storage.getStore();
}
const operations = ['identity', 'projects', 'access', 'operations', 'health', 'other'] as const;
type Operation = (typeof operations)[number];
/** Intentionally accepts no messages, request payloads, URLs, headers, email or content. */
export class Telemetry {
  private readonly spans: {
    id: string;
    operation: Operation;
    outcome: 'success' | 'failure';
    durationMs: number;
  }[] = [];
  private readonly counters = new Map<string, number>();
  record(operation: string, success: boolean, durationMs: number): void {
    const safe = (operations as readonly string[]).includes(operation)
      ? (operation as Operation)
      : 'other';
    const outcome = success ? 'success' : 'failure',
      key = safe + '.' + outcome;
    this.counters.set(key, (this.counters.get(key) ?? 0) + 1);
    this.spans.push({
      id: randomUUID(),
      operation: safe,
      outcome,
      durationMs: Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs)) : 0,
    });
    if (this.spans.length > 200) this.spans.shift();
  }
  snapshot() {
    return {
      counters: Object.fromEntries(this.counters),
      spans: this.spans.map((span) => ({ ...span })),
    };
  }
}
