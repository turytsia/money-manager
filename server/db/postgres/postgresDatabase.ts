import {
  UsernameTakenError,
  VersionConflictError,
  type Database,
  type RateLimitCount,
  type Session,
  type User,
} from '../database.js';
import type { SqlClient, SqlRow } from './sqlClient.js';

/**
 * The database layer on Postgres. It works with any Postgres that a
 * `SqlClient` can reach: Neon in production, PGlite on your own computer.
 *
 * Times go in as ISO strings and every parameter is cast, so the same SQL
 * behaves the same whichever driver sends it.
 */
export function createPostgresDatabase(client: SqlClient): Database {
  const query = (
    text: string,
    params: ReadonlyArray<unknown> = [],
  ): Promise<Array<SqlRow>> => client.query({ text, params });

  return {
    users: {
      create: async (user) => {
        const rows = await query(
          `INSERT INTO users (id, username, password_hash, created_at)
           VALUES ($1::uuid, $2::text, $3::text, $4::timestamptz)
           ON CONFLICT (username) DO NOTHING
           RETURNING id`,
          [
            user.id,
            user.username,
            user.passwordHash,
            user.createdAt.toISOString(),
          ],
        );
        if (rows.length === 0) {
          throw new UsernameTakenError(user.username);
        }
      },
      findById: async (id) =>
        toUserOrNull(await query(`${SELECT_USER} WHERE id = $1::uuid`, [id])),
      findByUsername: async (username) =>
        toUserOrNull(
          await query(`${SELECT_USER} WHERE username = $1::text`, [username]),
        ),
      list: async () =>
        (await query(`${SELECT_USER} ORDER BY username`)).map(toUser),
      setPasswordHash: async (id, passwordHash) => {
        await query(
          'UPDATE users SET password_hash = $2::text WHERE id = $1::uuid',
          [id, passwordHash],
        );
      },
      delete: async (id) => {
        await query('DELETE FROM users WHERE id = $1::uuid', [id]);
      },
    },
    sessions: {
      create: async (session) => {
        await query(
          `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
           VALUES ($1::text, $2::uuid, $3::timestamptz, $4::timestamptz)`,
          [
            session.tokenHash,
            session.userId,
            session.createdAt.toISOString(),
            session.expiresAt.toISOString(),
          ],
        );
      },
      find: async (tokenHash, now) => {
        const [row] = await query(
          `SELECT token_hash, user_id::text AS user_id, created_at, expires_at
           FROM sessions
           WHERE token_hash = $1::text AND expires_at > $2::timestamptz`,
          [tokenHash, now.toISOString()],
        );
        return row ? toSession(row) : null;
      },
      setExpiry: async (tokenHash, expiresAt) => {
        await query(
          'UPDATE sessions SET expires_at = $2::timestamptz WHERE token_hash = $1::text',
          [tokenHash, expiresAt.toISOString()],
        );
      },
      delete: async (tokenHash) => {
        await query('DELETE FROM sessions WHERE token_hash = $1::text', [
          tokenHash,
        ]);
      },
      deleteForUser: async (userId) => {
        await query('DELETE FROM sessions WHERE user_id = $1::uuid', [userId]);
      },
      deleteExpired: async (userId, now) => {
        await query(
          'DELETE FROM sessions WHERE user_id = $1::uuid AND expires_at <= $2::timestamptz',
          [userId, now.toISOString()],
        );
      },
    },
    documents: {
      readVersion: async (userId) => {
        const [row] = await query(
          'SELECT version FROM documents WHERE user_id = $1::uuid',
          [userId],
        );
        return row ? String(row.version) : null;
      },
      read: async (userId) => {
        const [row] = await query(
          'SELECT version, body FROM documents WHERE user_id = $1::uuid',
          [userId],
        );
        return row
          ? { version: String(row.version), body: String(row.body) }
          : null;
      },
      write: async (userId, document, expectedVersion, now) => {
        const params = [
          userId,
          document.version,
          document.body,
          now.toISOString(),
        ];
        const rows =
          expectedVersion === null
            ? await query(
                `INSERT INTO documents (user_id, version, body, updated_at)
                 VALUES ($1::uuid, $2::text, $3::text, $4::timestamptz)
                 ON CONFLICT (user_id) DO NOTHING
                 RETURNING user_id`,
                params,
              )
            : await query(
                `UPDATE documents
                 SET version = $2::text, body = $3::text, updated_at = $4::timestamptz
                 WHERE user_id = $1::uuid AND version = $5::text
                 RETURNING user_id`,
                [...params, expectedVersion],
              );
        if (rows.length === 0) {
          throw new VersionConflictError(userId);
        }
      },
    },
    snapshots: {
      // One statement, so the document is copied inside the database and
      // never travels to the server and back.
      keepCurrent: async (userId, day, now, expiresAt) => {
        const rows = await query(
          `INSERT INTO document_snapshots (user_id, day, body, created_at, expires_at)
           SELECT user_id, $2::date, body, $3::timestamptz, $4::timestamptz
           FROM documents
           WHERE user_id = $1::uuid
           ON CONFLICT (user_id, day) DO NOTHING
           RETURNING day`,
          [userId, day, now.toISOString(), expiresAt.toISOString()],
        );
        return rows.length > 0;
      },
      read: async (userId, day) => {
        const [row] = await query(
          'SELECT body FROM document_snapshots WHERE user_id = $1::uuid AND day = $2::date',
          [userId, day],
        );
        return row ? String(row.body) : null;
      },
      listDays: async (userId) =>
        (
          await query(
            `SELECT day::text AS day FROM document_snapshots
             WHERE user_id = $1::uuid ORDER BY day DESC`,
            [userId],
          )
        ).map(({ day }) => String(day)),
      deleteExpired: async (userId, now) => {
        await query(
          'DELETE FROM document_snapshots WHERE user_id = $1::uuid AND expires_at <= $2::timestamptz',
          [userId, now.toISOString()],
        );
      },
    },
    rateLimits: {
      read: async (keys) => {
        if (keys.length === 0) {
          return new Map();
        }
        const placeholders = keys.map((_key, index) => `$${index + 1}::text`);
        const rows = await query(
          `SELECT key, count, window_started_at FROM rate_limits
           WHERE key IN (${placeholders.join(', ')})`,
          keys,
        );
        return new Map(
          rows.map((row) => [String(row.key), toRateLimitCount(row)]),
        );
      },
      increment: async (key, now, windowStart) => {
        const [row] = await query(
          `INSERT INTO rate_limits (key, count, window_started_at)
           VALUES ($1::text, 1, $2::timestamptz)
           ON CONFLICT (key) DO UPDATE SET
             count = CASE WHEN rate_limits.window_started_at < $3::timestamptz
               THEN 1 ELSE rate_limits.count + 1 END,
             window_started_at = CASE WHEN rate_limits.window_started_at < $3::timestamptz
               THEN $2::timestamptz ELSE rate_limits.window_started_at END
           RETURNING count, window_started_at`,
          [key, now.toISOString(), windowStart.toISOString()],
        );
        return toRateLimitCount(row);
      },
      reset: async (key) => {
        await query('DELETE FROM rate_limits WHERE key = $1::text', [key]);
      },
      deleteStale: async (before) => {
        await query(
          'DELETE FROM rate_limits WHERE window_started_at < $1::timestamptz',
          [before.toISOString()],
        );
      },
    },
    close: () => client.close(),
  };
}

const SELECT_USER =
  'SELECT id::text AS id, username, password_hash, created_at FROM users';

function toUserOrNull(rows: Array<SqlRow>): User | null {
  return rows.length > 0 ? toUser(rows[0]) : null;
}

function toUser(row: SqlRow): User {
  return {
    id: String(row.id),
    username: String(row.username),
    passwordHash: String(row.password_hash),
    createdAt: toDate(row.created_at),
  };
}

function toSession(row: SqlRow): Session {
  return {
    tokenHash: String(row.token_hash),
    userId: String(row.user_id),
    createdAt: toDate(row.created_at),
    expiresAt: toDate(row.expires_at),
  };
}

function toRateLimitCount(row: SqlRow): RateLimitCount {
  return {
    count: Number(row.count),
    windowStartedAt: toDate(row.window_started_at),
  };
}

/** Drivers return timestamps either as Date objects or as text. */
function toDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}
