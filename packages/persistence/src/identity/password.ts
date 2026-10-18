import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { validatePassword, type PasswordHasher } from '@vega/domain';

export class Argon2PasswordHasher implements PasswordHasher {
  private derive(password: string, salt: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) =>
      argon2(
        'argon2id',
        { message: password, nonce: salt, parallelism: 1, tagLength: 32, memory: 65536, passes: 3 },
        (error, key) => (error ? reject(error) : resolve(key)),
      ),
    );
  }
  async hash(password: string): Promise<string> {
    validatePassword(password);
    const salt = randomBytes(16);
    const tag = await this.derive(password, salt);
    return `$argon2id$v=19$m=65536,t=3,p=1$${salt.toString('base64')}$${tag.toString('base64')}`;
  }
  async verify(encoded: string, password: string): Promise<boolean> {
    if (Buffer.byteLength(password, 'utf8') > 1024) return false;
    const match =
      /^\$argon2id\$v=19\$m=65536,t=3,p=1\$([A-Za-z0-9+/]{22}==)\$([A-Za-z0-9+/]{43}=)$/.exec(
        encoded,
      );
    if (!match) return false;
    const expected = Buffer.from(match[2]!, 'base64');
    const actual = await this.derive(password, Buffer.from(match[1]!, 'base64'));
    return timingSafeEqual(expected, actual);
  }
}
