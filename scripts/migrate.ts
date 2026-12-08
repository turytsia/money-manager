import { migrate } from '../server/db/postgres/migrations.js';
import { connect, runCli } from './cli.js';

/** Run before deploying code that needs a newer schema. */
async function main(): Promise<void> {
  const { client } = await connect();
  const applied = await migrate(client);
  process.stdout.write(
    applied.length > 0
      ? `Applied: ${applied.join(', ')}\n`
      : 'Already up to date.\n',
  );
}

runCli(main);
