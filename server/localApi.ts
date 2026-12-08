import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { createApi } from './api.js';
import { hashPassword } from './auth/passwords.js';
import { migrate } from './db/postgres/migrations.js';
import { createPgliteClient } from './db/postgres/pgliteClient.js';
import { createPostgresDatabase } from './db/postgres/postgresDatabase.js';
import type { RequestHandler } from './http.js';

export const LOCAL_USERNAME = 'dev';
export const LOCAL_PASSWORD = 'dev';

export interface LocalApi {
  handle: RequestHandler;
  close: () => Promise<void>;
}

/**
 * The API for `npm run dev` and `npm run preview`, on a Postgres that runs
 * inside the dev server and keeps its data in `dataDirectory`. It has one
 * user, dev with the password dev.
 */
export async function createLocalApi(dataDirectory: string): Promise<LocalApi> {
  await mkdir(dataDirectory, { recursive: true });
  const client = await createPgliteClient(dataDirectory);
  await migrate(client);
  const database = createPostgresDatabase(client);
  if (!(await database.users.findByUsername(LOCAL_USERNAME))) {
    // Created directly, because the password is shorter than real
    // accounts are allowed.
    await database.users.create({
      id: randomUUID(),
      username: LOCAL_USERNAME,
      passwordHash: await hashPassword(LOCAL_PASSWORD),
      createdAt: new Date(),
    });
  }
  return {
    handle: createApi({ database }).handle,
    close: () => database.close(),
  };
}
