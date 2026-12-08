import {
  AccountError,
  AccountFailure,
  type AccountClient,
} from '../../utilities/sync/accountClient';
import {
  PullStatus,
  PushStatus,
  SyncError,
  SyncFailure,
  type SyncProviderFactory,
} from '../../utilities/sync/syncProvider';

export const TEST_USERNAME = 'anna';
export const TEST_PASSWORD = 'secret';

/** A session of anna's that the cloud accepts from the start. */
export const SESSION_TOKEN = 'session-0';

export interface MemoryCloudOptions {
  /** Who can sign in: passwords by username. Anna with "secret" by default. */
  users?: Readonly<Record<string, string>>;
  /** Set to false to make every request fail as if there were no network. */
  isOnline?: boolean;
}

export interface MemoryCloud {
  createProvider: SyncProviderFactory;
  accountClient: AccountClient;
  /** What is saved in the cloud right now, or undefined if nothing is. */
  getDocument: () => unknown;
  /** Saves a document the way another device would. */
  saveFromOtherDevice: (data: unknown) => void;
  setOnline: (isOnline: boolean) => void;
  /** How many times something was saved. */
  getPushCount: () => number;
  /** Ends every session, as changing the password would. */
  revokeSessions: () => void;
  getSignedOutTokens: () => Array<string>;
}

/** A stand-in for the cloud that keeps one document and the sessions in memory. */
export function createMemoryCloud({
  users = { [TEST_USERNAME]: TEST_PASSWORD },
  isOnline: isInitiallyOnline = true,
}: MemoryCloudOptions = {}): MemoryCloud {
  let document: unknown;
  let versionNumber = 0;
  let pushCount = 0;
  let sessionCount = 0;
  let isOnline = isInitiallyOnline;
  const sessions = new Map([[SESSION_TOKEN, TEST_USERNAME]]);
  const signedOutTokens: Array<string> = [];

  const getVersion = (): string | null =>
    document === undefined ? null : `v${versionNumber}`;

  const check = (token: string): void => {
    if (!isOnline) {
      throw new SyncError(SyncFailure.Offline);
    }
    if (!sessions.has(token)) {
      throw new SyncError(SyncFailure.Unauthorized);
    }
  };

  const save = (data: unknown): string => {
    document = structuredClone(data);
    versionNumber += 1;
    return `v${versionNumber}`;
  };

  return {
    createProvider: (token) => ({
      pull: async (knownVersion) => {
        check(token);
        const version = getVersion();
        if (version === null) {
          return { status: PullStatus.Empty };
        }
        return version === knownVersion
          ? { status: PullStatus.Unchanged }
          : {
              status: PullStatus.Found,
              document: { version, data: structuredClone(document) },
            };
      },
      push: async (data, baseVersion) => {
        check(token);
        if (baseVersion !== getVersion()) {
          return { status: PushStatus.Conflict };
        }
        pushCount += 1;
        return { status: PushStatus.Saved, version: save(data) };
      },
    }),
    accountClient: {
      signIn: async (username, password) => {
        if (!isOnline) {
          throw new AccountError(AccountFailure.Offline);
        }
        const normalized = username.trim().toLowerCase();
        if (users[normalized] !== password) {
          throw new AccountError(AccountFailure.InvalidCredentials);
        }
        sessionCount += 1;
        const token = `session-${sessionCount}`;
        sessions.set(token, normalized);
        return { token, username: normalized };
      },
      signOut: async (token) => {
        sessions.delete(token);
        signedOutTokens.push(token);
      },
      checkPassword: async (token, password) => {
        if (!isOnline) {
          throw new AccountError(AccountFailure.Offline);
        }
        const username = sessions.get(token);
        if (username === undefined) {
          throw new AccountError(AccountFailure.Unauthorized);
        }
        return users[username] === password;
      },
    },
    getDocument: () => document,
    saveFromOtherDevice: (data) => {
      save(data);
    },
    setOnline: (nextIsOnline) => {
      isOnline = nextIsOnline;
    },
    getPushCount: () => pushCount,
    revokeSessions: () => sessions.clear(),
    getSignedOutTokens: () => [...signedOutTokens],
  };
}
