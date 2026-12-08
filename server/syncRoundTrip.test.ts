import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AccountFailure,
  type AccountClient,
} from '../src/utilities/sync/accountClient';
import { createHttpAccountClient } from '../src/utilities/sync/httpAccountClient';
import { createHttpSyncProvider } from '../src/utilities/sync/httpSyncProvider';
import {
  PullStatus,
  PushStatus,
  SyncFailure,
  type SyncProvider,
} from '../src/utilities/sync/syncProvider';
import {
  ORIGIN,
  setUpTestApi,
  TEST_PASSWORD,
  TEST_USERNAME,
} from './test/testApi.js';

const API_ROOT = './api/';
const DOCUMENT = { app: 'money-manager', version: 2, transactions: [] };
const CHANGED_DOCUMENT = { ...DOCUMENT, currency: 'EUR' };

/**
 * Runs the app's side against the server's side, with a made-up network in
 * between, to prove the two agree on how they talk.
 */
describe('the app talking to the server', () => {
  const context = setUpTestApi();
  const accountClient: AccountClient = createHttpAccountClient(API_ROOT);
  let contentTypes: Array<string | null>;
  let token: string;
  let provider: SyncProvider;

  beforeEach(async () => {
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      const request = new Request(new URL(url, `${ORIGIN}/`), init);
      contentTypes.push(request.headers.get('content-type'));
      return context.api.handle(request);
    });
    contentTypes = [];
    ({ token } = await accountClient.signIn(TEST_USERNAME, TEST_PASSWORD));
    contentTypes = [];
    provider = createHttpSyncProvider(`${API_ROOT}sync`, token);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('signing in', () => {
    it('should give the username the way the server keeps it', async () => {
      const session = await accountClient.signIn(' Anna ', TEST_PASSWORD);

      expect(session.username).toBe(TEST_USERNAME);
    });

    it('should fail with "invalid credentials" for a wrong password', async () => {
      await expect(
        accountClient.signIn(TEST_USERNAME, 'wrong password'),
      ).rejects.toMatchObject({ failure: AccountFailure.InvalidCredentials });
    });

    it('should say how long to wait after too many wrong passwords', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await accountClient.signIn(TEST_USERNAME, 'wrong').catch(() => null);
      }

      await expect(
        accountClient.signIn(TEST_USERNAME, TEST_PASSWORD),
      ).rejects.toMatchObject({
        failure: AccountFailure.TooManyAttempts,
        retryAfterSeconds: expect.any(Number),
      });
    });
  });

  describe('confirming the password', () => {
    it('should say whether it is right', async () => {
      expect(await accountClient.checkPassword(token, TEST_PASSWORD)).toBe(
        true,
      );
      expect(await accountClient.checkPassword(token, 'wrong')).toBe(false);
    });

    it('should fail with "unauthorized" once signed out', async () => {
      await accountClient.signOut(token);

      await expect(
        accountClient.checkPassword(token, TEST_PASSWORD),
      ).rejects.toMatchObject({ failure: AccountFailure.Unauthorized });
    });
  });

  it('should find nothing before anything was saved', async () => {
    expect(await provider.pull(null)).toEqual({ status: PullStatus.Empty });
  });

  it('should get back what it saved', async () => {
    const pushed = await provider.push(DOCUMENT, null);

    expect(pushed.status).toBe(PushStatus.Saved);
    expect(await provider.pull(null)).toEqual({
      status: PullStatus.Found,
      document: {
        version: pushed.status === PushStatus.Saved ? pushed.version : '',
        data: DOCUMENT,
      },
    });
  });

  it('should send its data compressed', async () => {
    await provider.push(DOCUMENT, null);

    expect(contentTypes).toEqual(['application/gzip']);
  });

  it('should be told when it already has the latest copy', async () => {
    const pushed = await provider.push(DOCUMENT, null);
    const version = pushed.status === PushStatus.Saved ? pushed.version : '';

    expect(await provider.pull(version)).toEqual({
      status: PullStatus.Unchanged,
    });
  });

  it('should be told when someone else saved first', async () => {
    await provider.push(DOCUMENT, null);

    expect(await provider.push(CHANGED_DOCUMENT, 'stale')).toEqual({
      status: PushStatus.Conflict,
    });
  });

  it('should save again from the version it just fetched', async () => {
    await provider.push(DOCUMENT, null);
    const pulled = await provider.pull(null);
    const version =
      pulled.status === PullStatus.Found ? pulled.document.version : '';

    expect((await provider.push(CHANGED_DOCUMENT, version)).status).toBe(
      PushStatus.Saved,
    );
  });

  it('should fail with "unauthorized" after signing out', async () => {
    await accountClient.signOut(token);

    await expect(provider.pull(null)).rejects.toMatchObject({
      failure: SyncFailure.Unauthorized,
    });
  });

  it('should fail with "unavailable" where there is no server', async () => {
    vi.stubGlobal(
      'fetch',
      async () => new Response('<html>Not found</html>', { status: 404 }),
    );

    await expect(provider.pull(null)).rejects.toMatchObject({
      failure: SyncFailure.Unavailable,
    });
    await expect(
      accountClient.signIn(TEST_USERNAME, TEST_PASSWORD),
    ).rejects.toMatchObject({ failure: AccountFailure.Unavailable });
  });

  it('should not blame the sign-in for a login page from the host', async () => {
    vi.stubGlobal(
      'fetch',
      async () => new Response('<html>Log in</html>', { status: 401 }),
    );

    await expect(provider.pull(null)).rejects.toMatchObject({
      failure: SyncFailure.Unavailable,
    });
  });

  it('should fail with "offline" when the network is down', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });

    await expect(provider.pull(null)).rejects.toMatchObject({
      failure: SyncFailure.Offline,
    });
    await expect(
      accountClient.signIn(TEST_USERNAME, TEST_PASSWORD),
    ).rejects.toMatchObject({ failure: AccountFailure.Offline });
  });
});
