import {
  PasswordCheckStatus,
  type AccountService,
} from './auth/accountService.js';
import { AuthStatus, type Authenticator } from './auth/authenticator.js';
import {
  readJsonObject,
  respond,
  respondToBodyProblem,
  type RequestHandler,
} from './http.js';

export interface PasswordCheckHandlerOptions {
  accounts: AccountService;
  authenticator: Authenticator;
  getClientAddress: (request: Request) => string | null;
}

/**
 * POST `{ password }` confirms the password of the signed-in user, before
 * the app does something that cannot be undone, such as erasing all data.
 * A wrong password is 403, so it is not mistaken for an ended session (401).
 */
export function createPasswordCheckHandler({
  accounts,
  authenticator,
  getClientAddress,
}: PasswordCheckHandlerOptions): RequestHandler {
  return async (request) => {
    if (request.method !== 'POST') {
      return respond(405, { error: 'method-not-allowed' });
    }
    const auth = await authenticator.authenticate(request);
    if (auth.status !== AuthStatus.Granted) {
      return respond(401, { error: 'unauthorized' });
    }
    const body = await readJsonObject(request, MAX_BODY_BYTES);
    if (typeof body === 'string') {
      return respondToBodyProblem(body);
    }
    if (typeof body.password !== 'string') {
      return respond(400, { error: 'invalid' });
    }
    const result = await accounts.checkPassword(
      auth.user.id,
      body.password,
      getClientAddress(request),
    );
    switch (result.status) {
      case PasswordCheckStatus.Valid:
        return respond(200, { status: 'valid' });
      case PasswordCheckStatus.Invalid:
        return respond(403, { error: 'invalid-password' });
      case PasswordCheckStatus.TooManyAttempts:
        return respond(
          429,
          {
            error: 'too-many-attempts',
            retryAfter: result.retryAfterSeconds,
          },
          { 'retry-after': String(result.retryAfterSeconds) },
        );
    }
  };
}

const MAX_BODY_BYTES = 4 * 1024;
