export interface User {
  id: string;
  /** Always normalised, see `normalizeUsername`. */
  username: string;
  passwordHash: string;
  createdAt: Date;
}

export interface Session {
  /** The token itself is never stored, only its hash. */
  tokenHash: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface StoredDocument {
  body: string;
  /** Changes every time the document is written. */
  version: string;
}

export interface RateLimitCount {
  count: number;
  windowStartedAt: Date;
}

export interface UserRepository {
  /** Throws `UsernameTakenError` when the name is already in use. */
  create: (user: User) => Promise<void>;
  findById: (id: string) => Promise<User | null>;
  findByUsername: (username: string) => Promise<User | null>;
  list: () => Promise<Array<User>>;
  setPasswordHash: (id: string, passwordHash: string) => Promise<void>;
  /** Also removes the user's sessions, document and snapshots. */
  delete: (id: string) => Promise<void>;
}

export interface SessionRepository {
  create: (session: Session) => Promise<void>;
  /** Null when there is no such session, or it had expired by `now`. */
  find: (tokenHash: string, now: Date) => Promise<Session | null>;
  setExpiry: (tokenHash: string, expiresAt: Date) => Promise<void>;
  delete: (tokenHash: string) => Promise<void>;
  deleteForUser: (userId: string) => Promise<void>;
  deleteExpired: (userId: string, now: Date) => Promise<void>;
}

export interface DocumentRepository {
  /** Null when the user has not saved anything yet. */
  readVersion: (userId: string) => Promise<string | null>;
  read: (userId: string) => Promise<StoredDocument | null>;
  /**
   * Saves only if the saved document is still at `expectedVersion`, or, with
   * null, if there is none yet. Throws `VersionConflictError` otherwise.
   */
  write: (
    userId: string,
    document: StoredDocument,
    expectedVersion: string | null,
    now: Date,
  ) => Promise<void>;
}

export interface SnapshotRepository {
  /**
   * Copies the user's current document as the copy of `day` (YYYY-MM-DD),
   * unless that day already has one. Returns whether a copy was made.
   */
  keepCurrent: (
    userId: string,
    day: string,
    now: Date,
    expiresAt: Date,
  ) => Promise<boolean>;
  read: (userId: string, day: string) => Promise<string | null>;
  /** Newest first. */
  listDays: (userId: string) => Promise<Array<string>>;
  deleteExpired: (userId: string, now: Date) => Promise<void>;
}

export interface RateLimitRepository {
  read: (keys: ReadonlyArray<string>) => Promise<Map<string, RateLimitCount>>;
  /**
   * Adds one, in a single atomic step. A count whose window started before
   * `windowStart` starts over at 1, with its window starting at `now`.
   */
  increment: (
    key: string,
    now: Date,
    windowStart: Date,
  ) => Promise<RateLimitCount>;
  reset: (key: string) => Promise<void>;
  deleteStale: (before: Date) => Promise<void>;
}

/**
 * Everything the server keeps. This is all the rest of the server knows
 * about storage, so moving to another database means writing one new
 * implementation that passes `describeDatabaseContract`.
 */
export interface Database {
  users: UserRepository;
  sessions: SessionRepository;
  documents: DocumentRepository;
  snapshots: SnapshotRepository;
  rateLimits: RateLimitRepository;
  close: () => Promise<void>;
}

export class VersionConflictError extends Error {
  constructor(userId: string) {
    super(`The document of user ${userId} is not at the expected version`);
    this.name = 'VersionConflictError';
  }
}

export class UsernameTakenError extends Error {
  constructor(username: string) {
    super(`The username "${username}" is already in use`);
    this.name = 'UsernameTakenError';
  }
}
