import { BlobNotFoundError, get, head } from '@vercel/blob';
import { describe, expect, it, vi } from 'vitest';
import { createVercelBlobStore } from './vercelBlobStore.js';

vi.mock('@vercel/blob', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vercel/blob')>()),
  get: vi.fn(),
  head: vi.fn(),
  put: vi.fn(),
}));

const KEY = 'users/default/data.json';
const BODY = '{"app":"money-manager"}';
const API_ETAG = 'etag-from-the-api';
const DOWNLOAD_ETAG = '"etag-from-the-download"';

describe('createVercelBlobStore', () => {
  describe('when a document is read', () => {
    it('should give the text of the document', async () => {
      givenDocument();

      const document = await createVercelBlobStore().read(KEY);

      expect(document?.body).toBe(BODY);
    });

    it('should give the same version that asking for the version gives', async () => {
      givenDocument();
      const store = createVercelBlobStore();

      const document = await store.read(KEY);

      expect(document?.version).toBe(await store.readVersion(KEY));
    });
  });

  it('should find nothing when there is no document', async () => {
    vi.mocked(head).mockRejectedValue(new BlobNotFoundError());
    vi.mocked(get).mockResolvedValue(null);

    expect(await createVercelBlobStore().read(KEY)).toBeNull();
  });
});

/** The service reports a different version string for a download than for `head`. */
function givenDocument(): void {
  vi.mocked(head).mockResolvedValue({
    url: '',
    downloadUrl: '',
    pathname: KEY,
    size: BODY.length,
    contentType: 'application/json',
    contentDisposition: '',
    cacheControl: '',
    uploadedAt: new Date(),
    etag: API_ETAG,
  });
  vi.mocked(get).mockResolvedValue({
    statusCode: 200,
    stream: new Response(BODY).body as ReadableStream<Uint8Array>,
    headers: new Headers(),
    blob: {
      url: '',
      downloadUrl: '',
      pathname: KEY,
      size: BODY.length,
      contentType: 'application/json',
      contentDisposition: '',
      cacheControl: '',
      uploadedAt: new Date(),
      etag: DOWNLOAD_ETAG,
    },
  });
}
