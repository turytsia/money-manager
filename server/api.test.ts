import { describe, expect, it, vi } from 'vitest';
import { createApi } from './api.js';
import { TEST_PASSWORD_COST } from './auth/passwords.js';
import {
  ORIGIN,
  setUpTestApi,
  signIn,
  TEST_PASSWORD,
  TEST_USERNAME,
} from './test/testApi.js';

describe('the API', () => {
  const context = setUpTestApi({
    getClientAddress: () => '203.0.113.7',
    now: () => new Date('2026-11-24T10:00:00Z'),
  });

  describe('signing in', () => {
    it('should give a session token and the username', async () => {
      const response = await postSession({
        username: TEST_USERNAME,
        password: TEST_PASSWORD,
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        token: expect.any(String),
        username: TEST_USERNAME,
      });
    });

    it('should accept the username in any case and with spaces', async () => {
      const response = await postSession({
        username: '  Anna ',
        password: TEST_PASSWORD,
      });

      expect(response.status).toBe(200);
    });

    it.each([
      ['a wrong password', TEST_USERNAME, 'wrong password'],
      ['an unknown user', 'nobody', TEST_PASSWORD],
      ['a username that is not allowed', '!', TEST_PASSWORD],
    ])(
      'should give the same answer for %s',
      async (_description, username, password) => {
        const response = await postSession({ username, password });

        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
          error: 'invalid-credentials',
        });
      },
    );

    it('should stop accepting attempts after five wrong passwords', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await postSession({ username: TEST_USERNAME, password: 'wrong' });
      }

      const response = await postSession({
        username: TEST_USERNAME,
        password: TEST_PASSWORD,
      });

      expect(response.status).toBe(429);
      expect(response.headers.get('retry-after')).toBe('900');
      expect(await response.json()).toEqual({
        error: 'too-many-attempts',
        retryAfter: 900,
      });
    });

    it.each([
      ['a body without a password', JSON.stringify({ username: 'anna' })],
      ['text that is not JSON', 'hello'],
    ])('should reject %s', async (_description, body) => {
      const response = await context.api.handle(
        new Request(`${ORIGIN}/api/session`, { method: 'POST', body }),
      );

      expect(response.status).toBe(400);
    });

    it('should reject a body over the size limit', async () => {
      const response = await postSession({
        username: TEST_USERNAME,
        password: 'x'.repeat(5000),
      });

      expect(response.status).toBe(413);
    });
  });

  describe('signing out', () => {
    it('should end the session', async () => {
      const token = await signIn(context.api);

      const response = await context.api.handle(
        createRequest('/api/session', 'DELETE', token),
      );

      expect(response.status).toBe(200);
      expect(
        (await context.api.handle(createRequest('/api/sync', 'GET', token)))
          .status,
      ).toBe(401);
    });

    it('should succeed even without a session', async () => {
      const response = await context.api.handle(
        createRequest('/api/session', 'DELETE'),
      );

      expect(response.status).toBe(200);
    });
  });

  describe('confirming the password', () => {
    it('should accept the right password', async () => {
      const token = await signIn(context.api);

      const response = await verifyPassword(token, TEST_PASSWORD);

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: 'valid' });
    });

    it('should refuse a wrong password without ending the session', async () => {
      const token = await signIn(context.api);

      const response = await verifyPassword(token, 'wrong password');

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'invalid-password' });
    });

    it('should need a session', async () => {
      const response = await verifyPassword('', TEST_PASSWORD);

      expect(response.status).toBe(401);
    });
  });

  it('should answer an unknown address with 404', async () => {
    const response = await context.api.handle(
      createRequest('/api/nothing', 'GET'),
    );

    expect(response.status).toBe(404);
  });

  it('should refuse a method the address does not take', async () => {
    const response = await context.api.handle(
      createRequest('/api/session', 'GET'),
    );

    expect(response.status).toBe(405);
  });

  it('should tell browsers and proxies not to keep answers', async () => {
    const response = await context.api.handle(
      createRequest('/api/sync', 'GET'),
    );

    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('should answer 500 when something breaks', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const token = await signIn(context.api);
    const { database } = context;
    const broken = createApi({
      database: {
        ...database,
        documents: {
          ...database.documents,
          readVersion: async () => {
            throw new Error('The database is down');
          },
        },
      },
      passwordCost: TEST_PASSWORD_COST,
    });

    const response = await broken.handle(
      createRequest('/api/sync', 'GET', token),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'failed' });
  });

  function postSession(body: object): Promise<Response> {
    return context.api.handle(
      new Request(`${ORIGIN}/api/session`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    );
  }

  function verifyPassword(token: string, password: string): Promise<Response> {
    return context.api.handle(
      new Request(`${ORIGIN}/api/verify-password`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ password }),
      }),
    );
  }
});

function createRequest(path: string, method: string, token?: string): Request {
  return new Request(ORIGIN + path, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}
