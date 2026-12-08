import { randomUUID } from 'node:crypto';
import { AuthStatus, type Authenticator } from './auth/authenticator.js';
import {
  VersionConflictError,
  type DocumentRepository,
  type SnapshotRepository,
} from './db/database.js';
import {
  isRecord,
  readBody,
  respond,
  RESPONSE_HEADERS,
  type RequestHandler,
} from './http.js';

/** Kept under Vercel's 4.5 MB limit for one request. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;

const SNAPSHOT_LIFETIME_DAYS = 60;
const DOCUMENT_APP_ID = 'money-manager';

export interface SyncHandlerOptions {
  documents: DocumentRepository;
  snapshots: SnapshotRepository;
  authenticator: Authenticator;
  now?: () => Date;
  createVersion?: () => string;
}

interface SavePayload {
  /** The version the sender last saw, or null if it saw no document. */
  baseVersion: string | null;
  data: object;
}

/**
 * Handles the two requests the app makes: GET to fetch the user's saved
 * document and PUT to replace it.
 *
 * A PUT only succeeds if the sender has seen the latest version. That is
 * what stops two devices from overwriting each other's changes.
 */
export function createSyncHandler({
  documents,
  snapshots,
  authenticator,
  now = () => new Date(),
  createVersion = randomUUID,
}: SyncHandlerOptions): RequestHandler {
  async function handleGet(
    request: Request,
    userId: string,
  ): Promise<Response> {
    const knownVersion = new URL(request.url).searchParams.get(
      KNOWN_VERSION_PARAMETER,
    );
    const version = await documents.readVersion(userId);
    if (version !== null && version === knownVersion) {
      return respond(200, { status: 'unchanged' });
    }
    const document = version === null ? null : await documents.read(userId);
    if (!document) {
      return respond(200, { status: 'empty' });
    }
    // The saved body is already JSON, so it is passed through as it is.
    const body = `{"status":"found","version":${JSON.stringify(document.version)},"data":${document.body}}`;
    return new Response(body, { status: 200, headers: RESPONSE_HEADERS });
  }

  async function handlePut(
    request: Request,
    userId: string,
  ): Promise<Response> {
    const text = await readBody(request, MAX_BODY_BYTES);
    if (text === undefined) {
      return respond(413, { error: 'too-large' });
    }
    const payload = parsePayload(text);
    if (!payload) {
      return respond(400, { error: 'invalid' });
    }
    const currentVersion = await documents.readVersion(userId);
    if (currentVersion !== payload.baseVersion) {
      return respond(409, { status: 'conflict' });
    }
    if (currentVersion !== null) {
      await keepDailySnapshot(userId);
    }
    const version = createVersion();
    try {
      await documents.write(
        userId,
        { body: JSON.stringify(payload.data), version },
        currentVersion,
        now(),
      );
      return respond(200, { status: 'saved', version });
    } catch (error) {
      if (error instanceof VersionConflictError) {
        return respond(409, { status: 'conflict' });
      }
      throw error;
    }
  }

  /**
   * Before the first change of each day, keeps a copy of the document as
   * it was. A mistake that gets synced can then be undone from that copy.
   */
  async function keepDailySnapshot(userId: string): Promise<void> {
    const time = now();
    const isCopied = await snapshots.keepCurrent(
      userId,
      time.toISOString().slice(0, ISO_DATE_LENGTH),
      time,
      new Date(time.getTime() + SNAPSHOT_LIFETIME_DAYS * DAY_MS),
    );
    if (isCopied) {
      await snapshots.deleteExpired(userId, time);
    }
  }

  return async (request) => {
    if (request.method !== 'GET' && request.method !== 'PUT') {
      return respond(405, { error: 'method-not-allowed' });
    }
    const auth = await authenticator.authenticate(request);
    if (auth.status !== AuthStatus.Granted) {
      return respond(401, { error: 'unauthorized' });
    }
    return request.method === 'GET'
      ? handleGet(request, auth.user.id)
      : handlePut(request, auth.user.id);
  };
}

const KNOWN_VERSION_PARAMETER = 'known';
const ISO_DATE_LENGTH = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

function parsePayload(text: string): SavePayload | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed)) {
    return undefined;
  }
  const { baseVersion = null, data } = parsed;
  const isValid =
    (baseVersion === null || typeof baseVersion === 'string') &&
    isRecord(data) &&
    data.app === DOCUMENT_APP_ID;
  return isValid ? { baseVersion, data } : undefined;
}
