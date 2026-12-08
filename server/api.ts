import {
  createAccountService,
  type AccountService,
} from './auth/accountService.js';
import type { PasswordCost } from './auth/passwords.js';
import { createSessionAuthenticator } from './auth/sessionAuthenticator.js';
import type { Database } from './db/database.js';
import { respond, type RequestHandler } from './http.js';
import { createPasswordCheckHandler } from './passwordCheckHandler.js';
import { createSessionHandler } from './sessionHandler.js';
import { createSyncHandler } from './syncHandler.js';

export interface ApiOptions {
  database: Database;
  /** Where a request came from, used to slow down password guessing. */
  getClientAddress?: (request: Request) => string | null;
  now?: () => Date;
  passwordCost?: PasswordCost;
  createVersion?: () => string;
}

export interface Api {
  handle: RequestHandler;
  accounts: AccountService;
}

/**
 * The whole server side of the app, on top of a database. It answers
 * standard web requests, so any host can serve it.
 */
export function createApi({
  database,
  getClientAddress = () => null,
  now,
  passwordCost,
  createVersion,
}: ApiOptions): Api {
  const accounts = createAccountService({ database, now, passwordCost });
  const authenticator = createSessionAuthenticator(accounts);
  const routes = new Map<string, RequestHandler>([
    [
      '/api/sync',
      createSyncHandler({
        documents: database.documents,
        snapshots: database.snapshots,
        authenticator,
        now,
        createVersion,
      }),
    ],
    ['/api/session', createSessionHandler({ accounts, getClientAddress })],
    [
      '/api/verify-password',
      createPasswordCheckHandler({ accounts, authenticator, getClientAddress }),
    ],
  ]);

  return {
    accounts,
    handle: async (request) => {
      const route = routes.get(new URL(request.url).pathname);
      if (!route) {
        return respond(404, { error: 'not-found' });
      }
      try {
        return await route(request);
      } catch (error) {
        console.error('API request failed', error);
        return respond(500, { error: 'failed' });
      }
    },
  };
}

/** Answers every request while the server has no database to use. */
export function createUnconfiguredApi(): RequestHandler {
  return async () => respond(503, { error: 'not-configured' });
}
