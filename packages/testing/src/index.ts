import { createHash } from 'node:crypto';

export const datasetId = 'vega.synthetic.v1';
const namespace = Buffer.from('1655080bbc7e5015820fa9b67ae9ab28', 'hex');

/** UUID v5, identical to the Python fixture generator, independent of execution order. */
export function stableId(key: string): string {
  const bytes = createHash('sha1')
    .update(namespace)
    .update(`${datasetId}:${key}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export class FakeClock {
  private time: number;
  constructor(iso = '2026-01-01T00:00:00.000Z') {
    this.time = Date.parse(iso);
    if (!Number.isFinite(this.time)) throw new Error('Invalid test clock');
  }
  now(): Date {
    return new Date(this.time);
  }
  advance(milliseconds: number): void {
    if (
      !Number.isSafeInteger(milliseconds) ||
      milliseconds < 0 ||
      !Number.isFinite(new Date(this.time + milliseconds).getTime())
    ) {
      throw new Error('Invalid clock advance');
    }
    this.time += milliseconds;
  }
}
