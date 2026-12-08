/** Answers one request. Uses only web standards, so any host can run it. */
export type RequestHandler = (request: Request) => Promise<Response>;

export enum BodyProblem {
  TooLarge = 'too-large',
  Invalid = 'invalid',
}

export const RESPONSE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
} as const;

export function respond(
  status: number,
  body: object,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...RESPONSE_HEADERS, ...headers },
  });
}

/** Returns the body as text, or undefined when it is over `maxBytes`. */
export async function readBody(
  request: Request,
  maxBytes: number,
): Promise<string | undefined> {
  if (!request.body) {
    return '';
  }
  const isCompressed = request.headers
    .get('content-type')
    ?.startsWith(GZIP_CONTENT_TYPE);
  const stream = isCompressed
    ? request.body.pipeThrough(new DecompressionStream('gzip'))
    : request.body;

  // Read in pieces and stop early, so a body that unpacks to something
  // huge cannot use up the function's memory.
  const reader = stream.getReader();
  const chunks: Array<Uint8Array> = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function readJsonObject(
  request: Request,
  maxBytes: number,
): Promise<Record<string, unknown> | BodyProblem> {
  const text = await readBody(request, maxBytes);
  if (text === undefined) {
    return BodyProblem.TooLarge;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : BodyProblem.Invalid;
  } catch {
    return BodyProblem.Invalid;
  }
}

export function respondToBodyProblem(problem: BodyProblem): Response {
  return problem === BodyProblem.TooLarge
    ? respond(413, { error: 'too-large' })
    : respond(400, { error: 'invalid' });
}

/** The token from an `Authorization: Bearer` header, or an empty string. */
export function getBearerToken(request: Request): string {
  const header = request.headers.get('authorization') ?? '';
  return header.startsWith(BEARER_PREFIX)
    ? header.slice(BEARER_PREFIX.length).trim()
    : '';
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const GZIP_CONTENT_TYPE = 'application/gzip';
const BEARER_PREFIX = 'Bearer ';
