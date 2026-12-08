import { getProductionApi } from '../server/productionApi.js';

export function POST(request: Request): Promise<Response> {
  return getProductionApi()(request);
}

export function DELETE(request: Request): Promise<Response> {
  return getProductionApi()(request);
}
