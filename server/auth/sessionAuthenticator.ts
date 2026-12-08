import { getBearerToken } from '../http.js';
import type { AccountService } from './accountService.js';
import { AuthStatus, type Authenticator } from './authenticator.js';

/** Lets in requests that carry a session token from signing in. */
export function createSessionAuthenticator(
  accounts: AccountService,
): Authenticator {
  return {
    authenticate: async (request) => {
      const user = await accounts.authenticate(getBearerToken(request));
      return user
        ? {
            status: AuthStatus.Granted,
            user: { id: user.id, username: user.username },
          }
        : { status: AuthStatus.Denied };
    },
  };
}
