import {
  createResettableDatabase,
  createTestDatabase,
} from '../../test/testDatabase.js';
import { describeDatabaseContract } from '../databaseContract.js';
import { migrate } from './migrations.js';
import { createNeonClient } from './neonClient.js';

describeDatabaseContract('Postgres (PGlite)', createTestDatabase);

// Set TEST_DATABASE_URL to a throwaway Neon branch to check that Neon
// behaves the same as PGlite. Every table in it is emptied.
const NEON_URL = process.env.TEST_DATABASE_URL;

if (NEON_URL) {
  describeDatabaseContract('Postgres (Neon)', async () => {
    const client = createNeonClient(NEON_URL);
    await migrate(client);
    return createResettableDatabase(client);
  });
}
