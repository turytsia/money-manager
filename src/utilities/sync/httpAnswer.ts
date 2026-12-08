/** Answers that mean "there is no sync server here", not "try again". */
export const UNAVAILABLE_STATUSES: ReadonlyArray<number> = [404, 405, 503];

/**
 * The JSON object in an answer, or undefined. A host without the API
 * answers with a web page instead, and so does Vercel when the deployment
 * is password protected.
 */
export async function readJson(
  response: Response,
): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = await response.json();
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}
