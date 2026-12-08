import type { SqlClient, SqlRow } from './sqlClient.js';

/**
 * Postgres running inside this process, for local development and tests.
 * Without a folder the database lives in memory only.
 *
 * Nothing the deployed functions load may import this file, or the
 * database engine would be bundled into them.
 */
export async function createPgliteClient(
  dataDirectory?: string,
): Promise<SqlClient> {
  const { PGlite } = await import('@electric-sql/pglite');
  const database = await PGlite.create(dataDirectory);

  return {
    query: async ({ text, params = [] }) =>
      (await database.query<SqlRow>(text, [...params])).rows,
    transaction: (statements) =>
      database.transaction(async (transaction) => {
        const results: Array<Array<SqlRow>> = [];
        for (const { text, params = [] } of statements) {
          results.push(
            (await transaction.query<SqlRow>(text, [...params])).rows,
          );
        }
        return results;
      }),
    close: () => database.close(),
  };
}
