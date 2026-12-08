import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { ORIGIN, setUpTestApi, signIn } from './test/testApi.js';

const URL = `${ORIGIN}/api/sync`;
const DOCUMENT = { app: 'money-manager', version: 2, transactions: [] };
const CHANGED_DOCUMENT = { ...DOCUMENT, currency: 'EUR' };

describe('the sync API', () => {
  const context = setUpTestApi({
    now: () => new Date('2026-11-24T10:00:00Z'),
  });
  let token: string;

  beforeEach(async () => {
    token = await signIn(context.api);
  });

  describe('when the request does not prove who it is from', () => {
    it('should refuse a request without a session', async () => {
      const response = await context.api.handle(new Request(URL));

      expect(response.status).toBe(401);
    });

    it('should refuse a session that does not exist', async () => {
      token = 'made-up';

      const response = await handle(createRequest('GET'));

      expect(response.status).toBe(401);
    });

    it('should refuse a session that was signed out', async () => {
      await handle(
        new Request(`${ORIGIN}/api/session`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${token}` },
        }),
      );

      const response = await handle(createRequest('GET'));

      expect(response.status).toBe(401);
    });
  });

  it('should say there is nothing saved yet', async () => {
    const response = await handle(createRequest('GET'));

    expect(await response.json()).toEqual({ status: 'empty' });
  });

  describe('when a document is saved', () => {
    it('should return it with its version on the next fetch', async () => {
      const saved = await save(DOCUMENT, null);

      const response = await handle(createRequest('GET'));

      expect(saved.status).toBe('saved');
      expect(await response.json()).toEqual({
        status: 'found',
        version: saved.version,
        data: DOCUMENT,
      });
    });

    it('should not send it again to a device that already has it', async () => {
      const { version } = await save(DOCUMENT, null);

      const response = await handle(
        createRequest('GET', undefined, `?known=${version}`),
      );

      expect(await response.json()).toEqual({ status: 'unchanged' });
    });

    it('should accept a body that was compressed', async () => {
      const body = new Uint8Array(
        gzipSync(JSON.stringify({ baseVersion: null, data: DOCUMENT })),
      );

      const response = await handle(
        createRequest('PUT', body, '', 'application/gzip'),
      );

      expect(response.status).toBe(200);
      expect(await readSaved()).toEqual(DOCUMENT);
    });
  });

  describe('when a device saves without having seen the latest version', () => {
    it('should refuse, so newer changes are not overwritten', async () => {
      await save(DOCUMENT, null);

      const response = await handle(
        createRequest(
          'PUT',
          JSON.stringify({ baseVersion: 'stale', data: CHANGED_DOCUMENT }),
        ),
      );

      expect(response.status).toBe(409);
      expect(await readSaved()).toEqual(DOCUMENT);
    });

    it('should refuse a first save when a document already exists', async () => {
      await save(DOCUMENT, null);

      const response = await handle(
        createRequest(
          'PUT',
          JSON.stringify({ baseVersion: null, data: CHANGED_DOCUMENT }),
        ),
      );

      expect(response.status).toBe(409);
    });
  });

  describe('when a saved document is replaced', () => {
    it('should keep a copy of how it was at the start of the day', async () => {
      const first = await save(DOCUMENT, null);
      const second = await save(CHANGED_DOCUMENT, first.version);
      await save(DOCUMENT, second.version);

      const copy = await context.database.snapshots.read(
        context.user.id,
        '2026-11-24',
      );

      expect(JSON.parse(copy ?? 'null')).toEqual(DOCUMENT);
    });
  });

  it.each([
    ['text that is not JSON', 'hello'],
    ['a body without data', JSON.stringify({ baseVersion: null })],
    [
      'data from another app',
      JSON.stringify({ baseVersion: null, data: { app: 'other' } }),
    ],
  ])('should reject %s', async (_description, body) => {
    const response = await handle(createRequest('PUT', body));

    expect(response.status).toBe(400);
  });

  it('should reject a body over the size limit', async () => {
    const body = JSON.stringify({
      baseVersion: null,
      data: { ...DOCUMENT, padding: 'x'.repeat(4 * 1024 * 1024) },
    });

    const response = await handle(createRequest('PUT', body));

    expect(response.status).toBe(413);
  });

  it('should keep the documents of different users apart', async () => {
    await context.api.accounts.createUser('ben', 'another long password');
    await save(DOCUMENT, null);
    token = await signIn(context.api, 'ben', 'another long password');

    const response = await handle(createRequest('GET'));

    expect(await response.json()).toEqual({ status: 'empty' });
  });

  it('should refuse other methods', async () => {
    const response = await handle(createRequest('POST', '{}'));

    expect(response.status).toBe(405);
  });

  function handle(request: Request): Promise<Response> {
    return context.api.handle(request);
  }

  function createRequest(
    method: string,
    body?: BodyInit,
    query: string = '',
    contentType: string = 'application/json',
  ): Request {
    return new Request(URL + query, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': contentType,
      },
      body,
    });
  }

  async function save(
    data: object,
    baseVersion: string | null,
  ): Promise<{ status: string; version: string }> {
    const response = await handle(
      createRequest('PUT', JSON.stringify({ baseVersion, data })),
    );
    return response.json();
  }

  async function readSaved(): Promise<unknown> {
    const document = await context.database.documents.read(context.user.id);
    return JSON.parse(document?.body ?? 'null');
  }
});
