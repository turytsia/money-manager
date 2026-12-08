import type { ContractDatabase } from '../db/databaseContract.js';
import { migrate } from '../db/postgres/migrations.js';
import { createPgliteClient } from '../db/postgres/pgliteClient.js';
import { createPostgresDatabase } from '../db/postgres/postgresDatabase.js';
import type { SqlClient } from '../db/postgres/sqlClient.js';

/**
 * A real Postgres in memory, with the schema in place. Starting one takes
 * a moment, so a test file opens one and resets it between tests.
 */
export async function createTestDatabase(): Promise<ContractDatabase> {
  const client = await createPgliteClient();
  await migrate(client);
  return createResettableDatabase(client);
}

export function createResettableDatabase(client: SqlClient): ContractDatabase {
  return {
    database: createPostgresDatabase(client),
    reset: async () => {
      // Sessions, documents and snapshots go with their users.
      await client.query({ text: 'TRUNCATE users, rate_limits CASCADE' });
    },
  };
}
