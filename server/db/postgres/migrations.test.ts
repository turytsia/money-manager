import { describe, expect, it } from 'vitest';
import { migrate, MIGRATIONS, type Migration } from './migrations.js';
import { createPgliteClient } from './pgliteClient.js';

describe('migrate', () => {
  it('should apply every migration to a new database', async () => {
    const client = await createPgliteClient();

    const applied = await migrate(client);

    expect(applied).toEqual(MIGRATIONS.map(({ name }) => name));
    await client.close();
  });

  it('should do nothing when the database is up to date', async () => {
    const client = await createPgliteClient();
    await migrate(client);

    expect(await migrate(client)).toEqual([]);
    await client.close();
  });

  it('should leave nothing behind when a migration fails', async () => {
    const client = await createPgliteClient();
    const broken: Migration = {
      id: 99,
      name: 'broken',
      statements: ['CREATE TABLE half_done (id integer)', 'NOT SQL'],
    };

    await expect(migrate(client, [broken])).rejects.toThrow();

    const tables = await client.query({
      text: "SELECT to_regclass('half_done') AS name",
    });
    expect(tables[0].name).toBeNull();
    expect(await migrate(client, [])).toEqual([]);
    await client.close();
  });

  it('should number migrations uniquely and in order', () => {
    const ids = MIGRATIONS.map(({ id }) => id);

    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
