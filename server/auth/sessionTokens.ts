import { createHash, randomBytes } from 'node:crypto';

/** A new random session token, given to the device that signed in. */
export function createSessionToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/**
 * What is stored instead of the token. Tokens are long and random, so a
 * fast hash is enough: it cannot be guessed back the way a password can.
 */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

const TOKEN_BYTES = 32;
