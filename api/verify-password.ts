import { getProductionApi } from '../server/productionApi.js';

export function POST(request: Request): Promise<Response> {
  return getProductionApi()(request);
}
