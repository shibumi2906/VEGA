export type AccountState = 'invited' | 'active' | 'blocked';
export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(encoded: string, password: string): Promise<boolean>;
}
export function normalizedEmail(value: string): string {
  const email = value.normalize('NFKC').trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email))
    throw new Error('INVALID_EMAIL');
  return email;
}
export function validatePassword(password: string): void {
  if ([...password].length < 12 || Buffer.byteLength(password, 'utf8') > 1024)
    throw new Error('PASSWORD_LENGTH');
}
