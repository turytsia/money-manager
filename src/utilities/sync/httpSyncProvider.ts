import { readJson, UNAVAILABLE_STATUSES } from './httpAnswer';
import {
  PullStatus,
  PushStatus,
  SyncError,
  SyncFailure,
  type SyncProvider,
} from './syncProvider';

const JSON_CONTENT_TYPE = 'application/json';
const GZIP_CONTENT_TYPE = 'application/gzip';
const KNOWN_VERSION_PARAMETER = 'known';

const UNAUTHORIZED_STATUSES: ReadonlyArray<number> = [401, 403];
const CONFLICT_STATUS = 409;

interface EncodedBody {
  body: BodyInit;
  contentType: string;
}

/**
 * Talks to the app's own sync endpoint (see `server/syncHandler.ts`). The
 * endpoint is plain HTTP and JSON, so it can sit on any host.
 */
export function createHttpSyncProvider(
  endpoint: string,
  token: string,
): SyncProvider {
  const authorization = `Bearer ${token}`;

  return {
    pull: async (knownVersion) => {
      const query =
        knownVersion === null
          ? ''
          : `?${KNOWN_VERSION_PARAMETER}=${encodeURIComponent(knownVersion)}`;
      const answer = await request(endpoint + query, {
        headers: { Authorization: authorization },
        cache: 'no-store',
      });
      if (answer.status === PullStatus.Found) {
        if (typeof answer.version !== 'string') {
          throw new SyncError(SyncFailure.Unknown);
        }
        return {
          status: PullStatus.Found,
          document: { version: answer.version, data: answer.data },
        };
      }
      if (
        answer.status === PullStatus.Empty ||
        answer.status === PullStatus.Unchanged
      ) {
        return { status: answer.status };
      }
      throw new SyncError(SyncFailure.Unavailable);
    },
    push: async (data, baseVersion) => {
      const { body, contentType } = await encodeBody(
        JSON.stringify({ baseVersion, data }),
      );
      const answer = await request(endpoint, {
        method: 'PUT',
        headers: { Authorization: authorization, 'Content-Type': contentType },
        body,
      });
      if (answer.status === PushStatus.Conflict) {
        return { status: PushStatus.Conflict };
      }
      if (
        answer.status === PushStatus.Saved &&
        typeof answer.version === 'string'
      ) {
        return { status: PushStatus.Saved, version: answer.version };
      }
      throw new SyncError(SyncFailure.Unknown);
    },
  };
}

async function request(
  url: string,
  init: RequestInit,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new SyncError(SyncFailure.Offline);
  }
  // Read first: a 401 web page comes from the host (for example Vercel's
  // deployment protection), not from our API, so it is not a sign-in problem.
  const answer = await readJson(response);
  if (!answer || UNAVAILABLE_STATUSES.includes(response.status)) {
    throw new SyncError(SyncFailure.Unavailable);
  }
  if (UNAUTHORIZED_STATUSES.includes(response.status)) {
    throw new SyncError(SyncFailure.Unauthorized);
  }
  if (!response.ok && response.status !== CONFLICT_STATUS) {
    throw new SyncError(SyncFailure.Unknown);
  }
  return answer;
}

/** Compresses the upload where the browser can, to save mobile data. */
async function encodeBody(text: string): Promise<EncodedBody> {
  if (typeof CompressionStream === 'undefined') {
    return { body: text, contentType: JSON_CONTENT_TYPE };
  }
  const compressed = new Blob([text])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  return {
    body: await new Response(compressed).blob(),
    contentType: GZIP_CONTENT_TYPE,
  };
}
