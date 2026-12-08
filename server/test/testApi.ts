import { afterAll, beforeAll, beforeEach } from 'vitest';
import { createApi, type Api, type ApiOptions } from '../api.js';
import { TEST_PASSWORD_COST } from '../auth/passwords.js';
import type { ContractDatabase } from '../db/databaseContract.js';
import type { Database, User } from '../db/database.js';
import { createTestDatabase } from './testDatabase.js';

export const ORIGIN = 'https://example.test';
export const TEST_USERNAME = 'anna';
export const TEST_PASSWORD = 'correct horse battery staple';

export interface TestApi {
  api: Api;
  database: Database;
  /** The user every test starts with, anna. */
  user: User;
}

/**
 * Gives each test a fresh API on an empty database, with the user anna
 * already created. Read the fields inside tests, not at the top of a file.
 */
export function setUpTestApi(
  options: Omit<ApiOptions, 'database'> = {},
): TestApi {
  const context = {} as TestApi;
  let target: ContractDatabase;

  beforeAll(async () => {
    target = await createTestDatabase();
  });

  afterAll(() => target.database.close());

  beforeEach(async () => {
    await target.reset();
    const api = createApi({
      database: target.database,
      passwordCost: TEST_PASSWORD_COST,
      ...options,
    });
    context.api = api;
    context.database = target.database;
    context.user = await api.accounts.createUser(TEST_USERNAME, TEST_PASSWORD);
  });

  return context;
}

/** Signs in over HTTP and returns the session token. */
export async function signIn(
  api: Api,
  username: string = TEST_USERNAME,
  password: string = TEST_PASSWORD,
): Promise<string> {
  const response = await api.handle(
    new Request(`${ORIGIN}/api/session`, {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  );
  const { token } = await response.json();
  return token;
}
