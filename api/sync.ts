import { getProductionApi } from '../server/productionApi.js';

// Each file here is one Vercel function. They all hand over to the same
// API, which does the routing.

export function GET(request: Request): Promise<Response> {
  return getProductionApi()(request);
}

export function PUT(request: Request): Promise<Response> {
  return getProductionApi()(request);
}
