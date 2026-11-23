import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export class AiCredentialCipher {
  private readonly key: Buffer;
  constructor(
    key: string,
    private readonly provider: 'openai' | 'gemini' = 'openai',
  ) {
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('AI_CREDENTIAL_ENCRYPTION_KEY_INVALID');
    this.key = Buffer.from(key, 'hex');
  }
  seal(secret: string, organizationId: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(`VEGA:AI:${this.provider}:v1:${organizationId}`));
    const body = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return [
      'v1',
      iv.toString('hex'),
      cipher.getAuthTag().toString('hex'),
      body.toString('hex'),
    ].join(':');
  }
  open(envelope: string, organizationId: string): string {
    if (!/^v1:[a-f0-9]{24}:[a-f0-9]{32}:[a-f0-9]+$/.test(envelope))
      throw new Error('AI_CREDENTIAL_ENVELOPE_INVALID');
    const [, iv, tag, body] = envelope.split(':');
    const cipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv!, 'hex'));
    cipher.setAAD(Buffer.from(`VEGA:AI:${this.provider}:v1:${organizationId}`));
    cipher.setAuthTag(Buffer.from(tag!, 'hex'));
    return Buffer.concat([cipher.update(Buffer.from(body!, 'hex')), cipher.final()]).toString(
      'utf8',
    );
  }
}
