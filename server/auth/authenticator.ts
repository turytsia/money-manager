export enum AuthStatus {
  Granted = 'granted',
  Denied = 'denied',
}

export interface AuthenticatedUser {
  id: string;
  username: string;
}

export type AuthResult =
  | { status: AuthStatus.Granted; user: AuthenticatedUser }
  | { status: AuthStatus.Denied };

/**
 * Decides who a request comes from. This is all the request handlers know
 * about signing in, so another way of signing in (for example through
 * Google) means writing one new implementation.
 */
export interface Authenticator {
  authenticate: (request: Request) => Promise<AuthResult>;
}
