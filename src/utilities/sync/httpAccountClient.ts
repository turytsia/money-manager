import {
  AccountError,
  AccountFailure,
  type AccountClient,
} from './accountClient';
import { readJson, UNAVAILABLE_STATUSES } from './httpAnswer';

/** Talks to the app's own API (see `server/api.ts`) under `apiRoot`. */
export function createHttpAccountClient(apiRoot: string): AccountClient {
  return {
    signIn: async (username, password) => {
      const { response, answer } = await send(`${apiRoot}session`, {
        method: 'POST',
        headers: { 'Content-Type': JSON_CONTENT_TYPE },
        body: JSON.stringify({ username, password }),
      });
      if (response.status === UNAUTHORIZED_STATUS) {
        throw new AccountError(AccountFailure.InvalidCredentials);
      }
      if (
        response.ok &&
        typeof answer.token === 'string' &&
        typeof answer.username === 'string'
      ) {
        return { token: answer.token, username: answer.username };
      }
      throw new AccountError(AccountFailure.Unknown);
    },
    signOut: async (token) => {
      try {
        await fetch(`${apiRoot}session`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // The session then ends on its own when it expires.
      }
    },
    checkPassword: async (token, password) => {
      const { response } = await send(`${apiRoot}verify-password`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': JSON_CONTENT_TYPE,
        },
        body: JSON.stringify({ password }),
      });
      if (response.status === WRONG_PASSWORD_STATUS) {
        return false;
      }
      if (response.status === UNAUTHORIZED_STATUS) {
        throw new AccountError(AccountFailure.Unauthorized);
      }
      if (response.ok) {
        return true;
      }
      throw new AccountError(AccountFailure.Unknown);
    },
  };
}

const JSON_CONTENT_TYPE = 'application/json';
const UNAUTHORIZED_STATUS = 401;
const WRONG_PASSWORD_STATUS = 403;
const TOO_MANY_ATTEMPTS_STATUS = 429;

interface Answer {
  response: Response;
  answer: Record<string, unknown>;
}

/** Sends a request and turns the failures every request can have into errors. */
async function send(url: string, init: RequestInit): Promise<Answer> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, cache: 'no-store' });
  } catch {
    throw new AccountError(AccountFailure.Offline);
  }
  const answer = await readJson(response);
  if (!answer || UNAVAILABLE_STATUSES.includes(response.status)) {
    throw new AccountError(AccountFailure.Unavailable);
  }
  if (response.status === TOO_MANY_ATTEMPTS_STATUS) {
    const retryAfter = Number(answer.retryAfter);
    throw new AccountError(
      AccountFailure.TooManyAttempts,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
    );
  }
  return { response, answer };
}
