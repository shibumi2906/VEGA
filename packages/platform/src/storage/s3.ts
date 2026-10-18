import { createHash, createHmac } from 'node:crypto';
export interface ObjectStorage {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
}
export class S3Storage implements ObjectStorage {
  constructor(
    readonly endpoint: string,
    readonly bucket: string,
    private readonly accessKey: string,
    private readonly secretKey: string,
  ) {
    const url = new URL(endpoint);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      !/^[-a-z0-9]{3,63}$/.test(bucket)
    )
      throw new Error('STORAGE_CONFIG_INVALID');
  }
  private async request(
    method: string,
    key: string,
    bytes: Buffer = Buffer.alloc(0),
    conditional = false,
  ) {
    const url = new URL(
      '/' + this.bucket + (key ? '/' + key.split('/').map(encodeURIComponent).join('/') : ''),
      this.endpoint,
    );
    const date = new Date().toISOString().replace(/[:-]|\.\d{3}/g, ''),
      day = date.slice(0, 8),
      hash = createHash('sha256').update(bytes).digest('hex');
    const signed = 'host;x-amz-content-sha256;x-amz-date',
      headers =
        'host:' + url.host + '\nx-amz-content-sha256:' + hash + '\nx-amz-date:' + date + '\n';
    const canonical = [method, url.pathname, '', headers, signed, hash].join('\n'),
      scope = day + '/us-east-1/s3/aws4_request';
    const hmac = (key: string | Buffer, value: string) =>
      createHmac('sha256', key).update(value).digest();
    const signing = hmac(
      hmac(hmac(hmac('AWS4' + this.secretKey, day), 'us-east-1'), 's3'),
      'aws4_request',
    );
    const signature = hmac(
      signing,
      'AWS4-HMAC-SHA256\n' +
        date +
        '\n' +
        scope +
        '\n' +
        createHash('sha256').update(canonical).digest('hex'),
    ).toString('hex');
    return fetch(url, {
      method,
      headers: {
        'x-amz-content-sha256': hash,
        'x-amz-date': date,
        authorization:
          'AWS4-HMAC-SHA256 Credential=' +
          this.accessKey +
          '/' +
          scope +
          ', SignedHeaders=' +
          signed +
          ', Signature=' +
          signature,
        ...(conditional ? { 'if-none-match': '*' } : {}),
      },
      ...(method === 'PUT' ? { body: new Uint8Array(bytes) } : {}),
      signal: AbortSignal.timeout(15000),
    });
  }
  async initialize() {
    const r = await this.request('PUT', '');
    if (!r.ok && r.status !== 409) throw new Error('STORAGE_BUCKET_FAILED');
  }
  async put(key: string, bytes: Buffer) {
    const r = await this.request('PUT', key, bytes, true);
    if (r.status === 412) {
      const prior = await this.get(key);
      if (!prior.equals(bytes)) throw new Error('IMMUTABLE_OBJECT_CONFLICT');
      return;
    }
    if (!r.ok) throw new Error('STORAGE_WRITE_FAILED');
  }
  async get(key: string) {
    const r = await this.request('GET', key);
    if (!r.ok) throw new Error('STORAGE_READ_FAILED');
    return Buffer.from(await r.arrayBuffer());
  }
}
