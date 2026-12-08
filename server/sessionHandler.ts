import { SignInStatus, type AccountService } from './auth/accountService.js';
import {
  getBearerToken,
  readJsonObject,
  respond,
  respondToBodyProblem,
  type RequestHandler,
} from './http.js';

export interface SessionHandlerOptions {
  accounts: AccountService;
  getClientAddress: (request: Request) => string | null;
}

/**
 * POST signs in with `{ username, password }` and returns a session token.
 * DELETE signs that session out. Signing out always succeeds, so a device
 * can sign out even if its session has already ended.
 */
export function createSessionHandler({
  accounts,
  getClientAddress,
}: SessionHandlerOptions): RequestHandler {
  async function signIn(request: Request): Promise<Response> {
    const body = await readJsonObject(request, MAX_BODY_BYTES);
    if (typeof body === 'string') {
      return respondToBodyProblem(body);
    }
    const { username, password } = body;
    if (typeof username !== 'string' || typeof password !== 'string') {
      return respond(400, { error: 'invalid' });
    }
    const result = await accounts.signIn(
      username,
      password,
      getClientAddress(request),
    );
    switch (result.status) {
      case SignInStatus.SignedIn:
        return respond(200, {
          token: result.token,
          username: result.user.username,
        });
      case SignInStatus.InvalidCredentials:
        return respond(401, { error: 'invalid-credentials' });
      case SignInStatus.TooManyAttempts:
        return respond(
          429,
          {
            error: 'too-many-attempts',
            retryAfter: result.retryAfterSeconds,
          },
          { 'retry-after': String(result.retryAfterSeconds) },
        );
    }
  }

  return async (request) => {
    if (request.method === 'POST') {
      return signIn(request);
    }
    if (request.method === 'DELETE') {
      await accounts.signOut(getBearerToken(request));
      return respond(200, { status: 'signed-out' });
    }
    return respond(405, { error: 'method-not-allowed' });
  };
}

const MAX_BODY_BYTES = 4 * 1024;
