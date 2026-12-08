import { randomBytes, randomUUID } from 'node:crypto';
import {
  UsernameTakenError,
  type Database,
  type User,
} from '../db/database.js';
import {
  DEFAULT_PASSWORD_COST,
  hashPassword,
  verifyPassword,
  type PasswordCost,
} from './passwords.js';
import { createSessionToken, hashSessionToken } from './sessionTokens.js';
import { getUsernameProblem, normalizeUsername } from './usernames.js';

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 256;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A session ends after this long without being used. */
const SESSION_LIFETIME_MS = 180 * DAY_MS;
/** Using a session moves its end at most this often, to save writes. */
const SESSION_RENEWAL_INTERVAL_MS = DAY_MS;

const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
/** Failed attempts allowed per window for one username. */
const USERNAME_ATTEMPT_LIMIT = 5;
/** Failed attempts allowed per window from one address, over all usernames. */
const ADDRESS_ATTEMPT_LIMIT = 20;

export enum SignInStatus {
  SignedIn = 'signed-in',
  InvalidCredentials = 'invalid-credentials',
  TooManyAttempts = 'too-many-attempts',
}

export enum PasswordCheckStatus {
  Valid = 'valid',
  Invalid = 'invalid',
  TooManyAttempts = 'too-many-attempts',
}

export type SignInResult =
  | { status: SignInStatus.SignedIn; token: string; user: User }
  | { status: SignInStatus.InvalidCredentials }
  | { status: SignInStatus.TooManyAttempts; retryAfterSeconds: number };

export type PasswordCheckResult =
  | { status: PasswordCheckStatus.Valid | PasswordCheckStatus.Invalid }
  | { status: PasswordCheckStatus.TooManyAttempts; retryAfterSeconds: number };

export interface AccountServiceOptions {
  database: Database;
  now?: () => Date;
  passwordCost?: PasswordCost;
}

export interface AccountService {
  /** `clientAddress` is where the request came from, if known. */
  signIn: (
    username: string,
    password: string,
    clientAddress: string | null,
  ) => Promise<SignInResult>;
  signOut: (token: string) => Promise<void>;
  /** The user a session token belongs to, or null. Using a session keeps it alive. */
  authenticate: (token: string) => Promise<User | null>;
  /** Confirms a signed-in user's password before something that cannot be undone. */
  checkPassword: (
    userId: string,
    password: string,
    clientAddress: string | null,
  ) => Promise<PasswordCheckResult>;
  createUser: (username: string, password: string) => Promise<User>;
  /** Also signs the user out on every device. */
  setPassword: (username: string, password: string) => Promise<void>;
  signOutEverywhere: (username: string) => Promise<void>;
  deleteUser: (username: string) => Promise<void>;
  findUser: (username: string) => Promise<User | null>;
  listUsers: () => Promise<Array<User>>;
}

/** Thrown when managing accounts breaks a rule. The message is for people. */
export class AccountRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountRuleError';
  }
}

/**
 * Who may use the cloud, and proof that a request comes from them.
 *
 * Failed attempts are counted in the database rather than in memory,
 * because each request may run in a different short-lived instance.
 */
export function createAccountService({
  database,
  now: clock = () => new Date(),
  passwordCost = DEFAULT_PASSWORD_COST,
}: AccountServiceOptions): AccountService {
  let dummyPasswordHash: Promise<string> | undefined;

  /**
   * Checks the password even when there is no such user, against a hash
   * that matches nothing, so the time taken does not reveal which
   * usernames exist.
   */
  async function isPasswordRight(
    user: User | null,
    password: string,
  ): Promise<boolean> {
    if (password.length > MAX_PASSWORD_LENGTH) {
      return false;
    }
    dummyPasswordHash ??= hashPassword(
      randomBytes(32).toString('hex'),
      passwordCost,
    );
    const hash = user?.passwordHash ?? (await dummyPasswordHash);
    const isMatch = await verifyPassword(password, hash);
    return user !== null && isMatch;
  }

  async function getRetryAfterSeconds(
    limits: ReadonlyArray<AttemptLimit>,
  ): Promise<number | null> {
    const time = clock().getTime();
    const counts = await database.rateLimits.read(limits.map(({ key }) => key));
    const waits = limits.flatMap(({ key, limit }) => {
      const count = counts.get(key);
      if (!count || count.count < limit) {
        return [];
      }
      const endsAt = count.windowStartedAt.getTime() + THROTTLE_WINDOW_MS;
      return endsAt > time ? [Math.ceil((endsAt - time) / 1000)] : [];
    });
    return waits.length > 0 ? Math.max(...waits) : null;
  }

  async function recordFailure(
    limits: ReadonlyArray<AttemptLimit>,
  ): Promise<void> {
    const now = clock();
    const windowStart = new Date(now.getTime() - THROTTLE_WINDOW_MS);
    await Promise.all(
      limits.map(({ key }) =>
        database.rateLimits.increment(key, now, windowStart),
      ),
    );
  }

  async function findUserToSignIn(username: string): Promise<User | null> {
    return getUsernameProblem(username) === undefined
      ? database.users.findByUsername(username)
      : null;
  }

  async function requireUser(username: string): Promise<User> {
    const user = await database.users.findByUsername(
      normalizeUsername(username),
    );
    if (!user) {
      throw new AccountRuleError(`There is no user called "${username}".`);
    }
    return user;
  }

  return {
    signIn: async (rawUsername, password, clientAddress) => {
      const username = normalizeUsername(rawUsername);
      const limits = getAttemptLimits(username, clientAddress);
      const retryAfterSeconds = await getRetryAfterSeconds(limits);
      if (retryAfterSeconds !== null) {
        return { status: SignInStatus.TooManyAttempts, retryAfterSeconds };
      }
      const user = await findUserToSignIn(username);
      if (!user || !(await isPasswordRight(user, password))) {
        await recordFailure(limits);
        return { status: SignInStatus.InvalidCredentials };
      }
      const now = clock();
      const token = createSessionToken();
      await database.rateLimits.reset(limits[0].key);
      await database.sessions.deleteExpired(user.id, now);
      await database.sessions.create({
        tokenHash: hashSessionToken(token),
        userId: user.id,
        createdAt: now,
        expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS),
      });
      await database.rateLimits.deleteStale(new Date(now.getTime() - DAY_MS));
      return { status: SignInStatus.SignedIn, token, user };
    },
    signOut: async (token) => {
      if (token !== '') {
        await database.sessions.delete(hashSessionToken(token));
      }
    },
    authenticate: async (token) => {
      if (token === '') {
        return null;
      }
      const now = clock();
      const tokenHash = hashSessionToken(token);
      const session = await database.sessions.find(tokenHash, now);
      if (!session) {
        return null;
      }
      const renewedExpiry = now.getTime() + SESSION_LIFETIME_MS;
      if (
        renewedExpiry - session.expiresAt.getTime() >=
        SESSION_RENEWAL_INTERVAL_MS
      ) {
        await database.sessions.setExpiry(tokenHash, new Date(renewedExpiry));
      }
      return database.users.findById(session.userId);
    },
    checkPassword: async (userId, password, clientAddress) => {
      const user = await database.users.findById(userId);
      if (!user) {
        return { status: PasswordCheckStatus.Invalid };
      }
      const limits = getAttemptLimits(user.username, clientAddress);
      const retryAfterSeconds = await getRetryAfterSeconds(limits);
      if (retryAfterSeconds !== null) {
        return {
          status: PasswordCheckStatus.TooManyAttempts,
          retryAfterSeconds,
        };
      }
      if (!(await isPasswordRight(user, password))) {
        await recordFailure(limits);
        return { status: PasswordCheckStatus.Invalid };
      }
      await database.rateLimits.reset(limits[0].key);
      return { status: PasswordCheckStatus.Valid };
    },
    createUser: async (rawUsername, password) => {
      const username = normalizeUsername(rawUsername);
      const problem = getUsernameProblem(username);
      if (problem !== undefined) {
        throw new AccountRuleError(problem);
      }
      assertNewPassword(password);
      const user: User = {
        id: randomUUID(),
        username,
        passwordHash: await hashPassword(password, passwordCost),
        createdAt: clock(),
      };
      try {
        await database.users.create(user);
      } catch (error) {
        if (error instanceof UsernameTakenError) {
          throw new AccountRuleError(
            `The username "${username}" is already taken.`,
          );
        }
        throw error;
      }
      return user;
    },
    setPassword: async (username, password) => {
      const user = await requireUser(username);
      assertNewPassword(password);
      await database.users.setPasswordHash(
        user.id,
        await hashPassword(password, passwordCost),
      );
      await database.sessions.deleteForUser(user.id);
    },
    signOutEverywhere: async (username) => {
      const user = await requireUser(username);
      await database.sessions.deleteForUser(user.id);
    },
    deleteUser: async (username) => {
      const user = await requireUser(username);
      await database.users.delete(user.id);
    },
    findUser: (username) =>
      database.users.findByUsername(normalizeUsername(username)),
    listUsers: () => database.users.list(),
  };
}

interface AttemptLimit {
  key: string;
  limit: number;
}

/** The username's limit comes first. */
function getAttemptLimits(
  username: string,
  clientAddress: string | null,
): Array<AttemptLimit> {
  const limits = [{ key: `user:${username}`, limit: USERNAME_ATTEMPT_LIMIT }];
  if (clientAddress) {
    limits.push({ key: `ip:${clientAddress}`, limit: ADDRESS_ATTEMPT_LIMIT });
  }
  return limits;
}

function assertNewPassword(password: string): void {
  if (
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    throw new AccountRuleError(
      `A password is ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters long.`,
    );
  }
}
