import { parseArgs } from 'node:util';
import {
  createAccountService,
  type AccountService,
} from '../server/auth/accountService.js';
import type { Database, User } from '../server/db/database.js';
import { migrate } from '../server/db/postgres/migrations.js';
import { ask, CliError, connect, runCli } from './cli.js';

const USAGE = `Usage: npm run users -- <command>

  create <username>          Adds a user. Asks for the password.
  list                       Lists all users.
  set-password <username>    Changes the password. Signs the user out everywhere.
  sign-out <username>        Signs the user out on every device.
  delete <username>          Deletes the user and all their data.
  export <username> [--day YYYY-MM-DD]
                             Prints the user's data, or the copy kept on a day,
                             as a backup file the app can import.`;

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { day: { type: 'string' } },
  });
  const [command, username] = positionals;
  if (command === undefined || command === 'help') {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (!COMMANDS.has(command)) {
    throw new CliError(`Unknown command "${command}".\n\n${USAGE}`);
  }
  if (command !== 'list' && username === undefined) {
    throw new CliError(`"${command}" needs a username.\n\n${USAGE}`);
  }
  const { client, database } = await connect();
  await migrate(client);
  const accounts = createAccountService({ database });
  if (command === 'list' || username === undefined) {
    await listUsers(accounts);
    return;
  }
  switch (command) {
    case 'create':
      await createUser(accounts, username);
      break;
    case 'set-password':
      await accounts.setPassword(username, await askNewPassword());
      process.stdout.write('Password changed. Sign in again on each device.\n');
      break;
    case 'sign-out':
      await accounts.signOutEverywhere(username);
      process.stdout.write('Signed out on every device.\n');
      break;
    case 'delete':
      await deleteUser(accounts, username);
      break;
    case 'export':
      await exportData(
        database,
        await requireUser(accounts, username),
        values.day,
      );
      break;
  }
}

const COMMANDS = new Set([
  'create',
  'list',
  'set-password',
  'sign-out',
  'delete',
  'export',
]);

async function createUser(
  accounts: AccountService,
  username: string,
): Promise<void> {
  const user = await accounts.createUser(username, await askNewPassword());
  process.stdout.write(`Created ${user.username}.\n`);
}

async function listUsers(accounts: AccountService): Promise<void> {
  const users = await accounts.listUsers();
  const lines = users.map(
    ({ username, createdAt }) =>
      `${username}  (created ${createdAt.toISOString().slice(0, 10)})`,
  );
  process.stdout.write(
    lines.length > 0 ? `${lines.join('\n')}\n` : 'No users yet.\n',
  );
}

async function deleteUser(
  accounts: AccountService,
  username: string,
): Promise<void> {
  const user = await requireUser(accounts, username);
  const typed = await ask(
    `This deletes ${user.username} and all their data. Type the username to confirm: `,
  );
  if (typed.trim().toLowerCase() !== user.username) {
    throw new CliError('Nothing was deleted.');
  }
  await accounts.deleteUser(user.username);
  process.stdout.write(`Deleted ${user.username}.\n`);
}

async function exportData(
  database: Database,
  user: User,
  day: string | undefined,
): Promise<void> {
  if (day === undefined) {
    const document = await database.documents.read(user.id);
    if (!document) {
      throw new CliError(`${user.username} has not synced anything yet.`);
    }
    process.stdout.write(`${document.body}\n`);
    return;
  }
  const body = DAY_PATTERN.test(day)
    ? await database.snapshots.read(user.id, day)
    : null;
  if (body === null) {
    const days = await database.snapshots.listDays(user.id);
    throw new CliError(
      `There is no copy for "${day}". Copies are kept for: ${days.join(', ') || 'no days yet'}.`,
    );
  }
  process.stdout.write(`${body}\n`);
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

async function requireUser(
  accounts: AccountService,
  username: string,
): Promise<User> {
  const user = await accounts.findUser(username);
  if (!user) {
    throw new CliError(`There is no user called "${username}".`);
  }
  return user;
}

async function askNewPassword(): Promise<string> {
  const password = await ask('Password: ', true);
  const repeated = await ask('Repeat the password: ', true);
  if (password !== repeated) {
    throw new CliError('The passwords do not match.');
  }
  return password;
}

// Last, so every constant above is set before it runs.
runCli(main);
