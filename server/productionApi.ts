import { createApi, createUnconfiguredApi } from './api.js';
import { createNeonClient } from './db/postgres/neonClient.js';
import { createPostgresDatabase } from './db/postgres/postgresDatabase.js';
import type { RequestHandler } from './http.js';

let productionApi: RequestHandler | undefined;

/**
 * The API as deployed. This is the one place that picks the database: to
 * move to another one, build a different `Database` here.
 */
export function getProductionApi(): RequestHandler {
  productionApi ??= createProductionApi(process.env.DATABASE_URL);
  return productionApi;
}

export function createProductionApi(
  databaseUrl: string | undefined,
): RequestHandler {
  if (!databaseUrl) {
    return createUnconfiguredApi();
  }
  return createApi({
    database: createPostgresDatabase(createNeonClient(databaseUrl)),
    getClientAddress,
  }).handle;
}

/** Vercel sets this header itself, so a client cannot fake it. */
function getClientAddress(request: Request): string | null {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null;
}
