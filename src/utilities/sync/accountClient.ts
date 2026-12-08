export enum AccountFailure {
  /** The username or password is not right. */
  InvalidCredentials = 'invalid-credentials',
  /** Too many wrong passwords in a row. See `retryAfterSeconds`. */
  TooManyAttempts = 'too-many-attempts',
  /** The session has ended, so the user has to sign in again. */
  Unauthorized = 'unauthorized',
  /** There is no working server at this address. */
  Unavailable = 'unavailable',
  Offline = 'offline',
  Unknown = 'unknown',
}

export interface AccountSession {
  token: string;
  /** As the server stores it, which may differ from what was typed. */
  username: string;
}

/**
 * Signing in and out of the cloud. Like `SyncProvider`, this is all the
 * app knows about the server's accounts.
 */
export interface AccountClient {
  /** Throws `AccountError` when it does not work. */
  signIn: (username: string, password: string) => Promise<AccountSession>;
  /** Ends the session on the server. Never fails: the device forgets it anyway. */
  signOut: (token: string) => Promise<void>;
  /**
   * Whether this is the signed-in user's password. Throws `AccountError`
   * when that cannot be checked.
   */
  checkPassword: (token: string, password: string) => Promise<boolean>;
}

export class AccountError extends Error {
  readonly failure: AccountFailure;
  readonly retryAfterSeconds: number | undefined;

  constructor(failure: AccountFailure, retryAfterSeconds?: number) {
    super(`Account request failed: ${failure}`);
    this.name = 'AccountError';
    this.failure = failure;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
