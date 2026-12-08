import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export interface PasswordCost {
  /** Work factor N as a power of two. */
  logN: number;
  /** Block size. */
  r: number;
  /** Parallelization. */
  p: number;
}

/** The level OWASP recommends for scrypt. About 128 MB and a fraction of a second. */
export const DEFAULT_PASSWORD_COST: PasswordCost = { logN: 17, r: 8, p: 1 };

/** Fast and weak, for tests only. */
export const TEST_PASSWORD_COST: PasswordCost = { logN: 4, r: 8, p: 1 };

/**
 * Hashes a password for storage. The cost is stored in the result, so it
 * can be raised later without breaking existing passwords.
 */
export async function hashPassword(
  password: string,
  cost: PasswordCost = DEFAULT_PASSWORD_COST,
): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await deriveKey(password, salt, cost);
  return [
    SCHEME,
    cost.logN,
    cost.r,
    cost.p,
    salt.toString(ENCODING),
    key.toString(ENCODING),
  ].join(SEPARATOR);
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parsed = parseHash(storedHash);
  if (!parsed) {
    return false;
  }
  const key = await deriveKey(password, parsed.salt, parsed.cost);
  return key.length === parsed.key.length && timingSafeEqual(key, parsed.key);
}

const SCHEME = 'scrypt';
const SEPARATOR = '$';
const ENCODING = 'base64url';
const SALT_LENGTH = 16;
const KEY_LENGTH = 32;
const MAX_LOG_N = 20;

interface ParsedHash {
  cost: PasswordCost;
  salt: Buffer;
  key: Buffer;
}

function deriveKey(
  password: string,
  salt: Buffer,
  { logN, r, p }: PasswordCost,
): Promise<Buffer> {
  const N = 2 ** logN;
  return new Promise((resolve, reject) => {
    scrypt(
      // The same password typed on different devices can arrive in
      // different Unicode forms.
      password.normalize('NFC'),
      salt,
      KEY_LENGTH,
      // Node allows 32 MB by default, less than the recommended cost needs.
      { N, r, p, maxmem: 256 * N * r },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

function parseHash(storedHash: string): ParsedHash | undefined {
  const parts = storedHash.split(SEPARATOR);
  if (parts.length !== 6 || parts[0] !== SCHEME) {
    return undefined;
  }
  const [logN, r, p] = parts.slice(1, 4).map(Number);
  const isCostValid =
    Number.isInteger(logN) &&
    logN > 0 &&
    logN <= MAX_LOG_N &&
    Number.isInteger(r) &&
    r > 0 &&
    Number.isInteger(p) &&
    p > 0;
  if (!isCostValid) {
    return undefined;
  }
  return {
    cost: { logN, r, p },
    salt: Buffer.from(parts[4], ENCODING),
    key: Buffer.from(parts[5], ENCODING),
  };
}
