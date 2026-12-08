import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { AccountRuleError } from '../server/auth/accountService.js';
import type { Database } from '../server/db/database.js';
import { createNeonClient } from '../server/db/postgres/neonClient.js';
import { createPgliteClient } from '../server/db/postgres/pgliteClient.js';
import { createPostgresDatabase } from '../server/db/postgres/postgresDatabase.js';
import type { SqlClient } from '../server/db/postgres/sqlClient.js';

/** Made by `npx vercel env pull .env.local --environment=production`. */
const ENV_FILE = '.env.local';

/** `pglite:<folder>` opens a local database, such as the dev server's. */
const PGLITE_PREFIX = 'pglite:';

export interface Connection {
  client: SqlClient;
  database: Database;
}

/** A failure to report as a plain message, without a stack trace. */
export class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliError';
  }
}

/** Runs a command and ends the process with its outcome. */
export function runCli(main: () => Promise<void>): void {
  main().then(
    () => process.exit(0),
    (error: unknown) => {
      const isExpected =
        error instanceof CliError || error instanceof AccountRuleError;
      console.error(isExpected ? error.message : error);
      process.exit(1);
    },
  );
}

/**
 * Opens the database in DATABASE_URL, taken from the environment or from
 * .env.local. Says which database it is, so a wrong one is noticed.
 */
export async function connect(): Promise<Connection> {
  if (!process.env.DATABASE_URL && existsSync(ENV_FILE)) {
    process.loadEnvFile(ENV_FILE);
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new CliError(
      `DATABASE_URL is not set. Run "npx vercel env pull ${ENV_FILE} --environment=production" first.`,
    );
  }
  const isLocal = url.startsWith(PGLITE_PREFIX);
  const client = isLocal
    ? await createPgliteClient(url.slice(PGLITE_PREFIX.length))
    : createNeonClient(url);
  console.error(`Database: ${isLocal ? url : new URL(url).host}`);
  return { client, database: createPostgresDatabase(client) };
}

/**
 * Asks a question on the terminal. With `isHidden`, what is typed is not
 * shown. Questions go to stderr, so stdout stays clean for output.
 */
export async function ask(question: string, isHidden = false): Promise<string> {
  process.stderr.write(question);
  if (!process.stdin.isTTY) {
    return readPipedLine();
  }
  return isHidden ? readHiddenLine() : readLine();
}

let pipedLines: AsyncIterator<string> | undefined;

async function readPipedLine(): Promise<string> {
  pipedLines ??= createInterface({ input: process.stdin })[
    Symbol.asyncIterator
  ]();
  const { value, done } = await pipedLines.next();
  process.stderr.write('\n');
  return done ? '' : value;
}

function readLine(): Promise<string> {
  const lines = createInterface({
    input: process.stdin,
    output: process.stderr,
  });
  return new Promise((resolve) => {
    lines.question('', (answer) => {
      lines.close();
      resolve(answer);
    });
  });
}

function readHiddenLine(): Promise<string> {
  const { stdin } = process;
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error?: Error): void => {
      stdin.off('data', handleData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write('\n');
      if (error) {
        reject(error);
      } else {
        resolve(value);
      }
    };
    const handleData = (chunk: Buffer): void => {
      for (const character of chunk.toString('utf8')) {
        if (character === '\r' || character === '\n') {
          finish();
          return;
        }
        if (character === CTRL_C) {
          finish(new CliError('Cancelled.'));
          return;
        }
        value =
          character === BACKSPACE || character === DELETE
            ? value.slice(0, -1)
            : value + character;
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', handleData);
  });
}

const CTRL_C = '\u0003';
const BACKSPACE = '\b';
const DELETE = '\u007f';
