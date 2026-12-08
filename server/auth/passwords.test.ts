import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PASSWORD_COST,
  hashPassword,
  TEST_PASSWORD_COST,
  verifyPassword,
} from './passwords.js';

describe('passwords', () => {
  it('should accept the password that was hashed and nothing else', async () => {
    const hash = await hashPassword('correct horse', TEST_PASSWORD_COST);

    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('correct horse ', hash)).toBe(false);
  });

  it('should hash the same password differently each time', async () => {
    const first = await hashPassword('correct horse', TEST_PASSWORD_COST);
    const second = await hashPassword('correct horse', TEST_PASSWORD_COST);

    expect(first).not.toBe(second);
  });

  it('should store the cost with the hash', async () => {
    const hash = await hashPassword('correct horse', TEST_PASSWORD_COST);

    expect(hash.startsWith('scrypt$4$8$1$')).toBe(true);
  });

  it('should accept the same letters typed in another Unicode form', async () => {
    const hash = await hashPassword('café', TEST_PASSWORD_COST);

    expect(await verifyPassword('café', hash)).toBe(true);
  });

  it.each([
    ['text that is not a hash', 'hello'],
    ['another scheme', 'bcrypt$4$8$1$c2FsdA$a2V5'],
    ['an absurd cost', 'scrypt$40$8$1$c2FsdA$a2V5'],
  ])('should refuse %s', async (_description, storedHash) => {
    expect(await verifyPassword('correct horse', storedHash)).toBe(false);
  });

  it('should work at the cost used in production', async () => {
    const hash = await hashPassword('correct horse', DEFAULT_PASSWORD_COST);

    expect(await verifyPassword('correct horse', hash)).toBe(true);
  });
});
