import { describe, expect, it } from 'vitest';
import { createProductionApi } from './productionApi.js';

describe('createProductionApi', () => {
  it('should answer that it is not set up while there is no database', async () => {
    const handle = createProductionApi(undefined);

    const response = await handle(new Request('https://example.test/api/sync'));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'not-configured' });
  });
});
