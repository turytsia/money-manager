import type { SqlClient } from './sqlClient.js';

export interface Migration {
  id: number;
  name: string;
  /** One statement each, because Neon's HTTP driver runs one at a time. */
  statements: ReadonlyArray<string>;
}

/**
 * Every change to the schema, oldest first. A migration that has shipped is
 * never edited: a further change gets a new migration. Each one must keep
 * the code that is already deployed working, because the database is
 * migrated before the new code goes live.
 */
export const MIGRATIONS: ReadonlyArray<Migration> = [
  {
    id: 1,
    name: 'accounts and documents',
    statements: [
      `CREATE TABLE users (
        id uuid PRIMARY KEY,
        username text NOT NULL UNIQUE,
        password_hash text NOT NULL,
        created_at timestamptz NOT NULL
      )`,
      `CREATE TABLE sessions (
        token_hash text PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL
      )`,
      'CREATE INDEX sessions_user_id_index ON sessions (user_id)',
      `CREATE TABLE documents (
        user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
        version text NOT NULL,
        body text NOT NULL,
        updated_at timestamptz NOT NULL
      )`,
      `CREATE TABLE document_snapshots (
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        day date NOT NULL,
        body text NOT NULL,
        created_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL,
        PRIMARY KEY (user_id, day)
      )`,
      `CREATE TABLE rate_limits (
        key text PRIMARY KEY,
        count integer NOT NULL,
        window_started_at timestamptz NOT NULL
      )`,
    ],
  },
];

/** Applies the migrations the database does not have yet. Returns their names. */
export async function migrate(
  client: SqlClient,
  migrations: ReadonlyArray<Migration> = MIGRATIONS,
): Promise<Array<string>> {
  await client.query({ text: CREATE_MIGRATIONS_TABLE });
  const rows = await client.query({ text: 'SELECT id FROM schema_migrations' });
  const appliedIds = new Set(rows.map(({ id }) => Number(id)));
  const applied: Array<string> = [];
  for (const { id, name, statements } of migrations) {
    if (appliedIds.has(id)) {
      continue;
    }
    // Postgres can undo schema changes too, so a failure leaves nothing
    // half-applied.
    await client.transaction([
      ...statements.map((text) => ({ text })),
      {
        text: 'INSERT INTO schema_migrations (id, name, applied_at) VALUES ($1, $2, $3)',
        params: [id, name, new Date().toISOString()],
      },
    ]);
    applied.push(name);
  }
  return applied;
}

const CREATE_MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  id integer PRIMARY KEY,
  name text NOT NULL,
  applied_at timestamptz NOT NULL
)`;
