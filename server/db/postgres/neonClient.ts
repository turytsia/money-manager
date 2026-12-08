import { neon } from '@neondatabase/serverless';
import type { SqlClient, SqlRow } from './sqlClient.js';

/**
 * Talks to Neon over HTTP. Each query is one request with no connection to
 * keep open, which suits functions that start and stop all the time.
 */
export function createNeonClient(connectionString: string): SqlClient {
  const sql = neon(connectionString);

  return {
    query: async ({ text, params = [] }) =>
      (await sql.query(text, [...params])) as Array<SqlRow>,
    transaction: async (statements) =>
      (await sql.transaction(
        statements.map(({ text, params = [] }) => sql.query(text, [...params])),
      )) as Array<Array<SqlRow>>,
    close: async () => undefined,
  };
}
