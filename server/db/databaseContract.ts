import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  UsernameTakenError,
  VersionConflictError,
  type Database,
  type User,
} from './database.js';

export interface ContractDatabase {
  database: Database;
  /** Removes all data, leaving the schema in place. */
  reset: () => Promise<void>;
}

/**
 * The behavior every implementation of `Database` must have. An adapter
 * for another database runs this suite in its own test file.
 */
export function describeDatabaseContract(
  name: string,
  open: () => Promise<ContractDatabase>,
): void {
  describe(`${name} database`, () => {
    let target: ContractDatabase;
    let database: Database;

    beforeAll(async () => {
      target = await open();
      database = target.database;
    });

    afterAll(() => database.close());

    beforeEach(() => target.reset());

    describe('users', () => {
      it('should find a created user by id and by name', async () => {
        const user = await addUser(database, 'anna');

        expect(await database.users.findById(user.id)).toEqual(user);
        expect(await database.users.findByUsername('anna')).toEqual(user);
      });

      it('should find nobody under an unknown name', async () => {
        expect(await database.users.findByUsername('nobody')).toBeNull();
      });

      it('should refuse a name that is already taken', async () => {
        await addUser(database, 'anna');

        await expect(addUser(database, 'anna')).rejects.toBeInstanceOf(
          UsernameTakenError,
        );
      });

      it('should list users by name', async () => {
        await addUser(database, 'ben');
        await addUser(database, 'anna');

        const users = await database.users.list();

        expect(users.map(({ username }) => username)).toEqual(['anna', 'ben']);
      });

      it('should change the password hash', async () => {
        const user = await addUser(database, 'anna');

        await database.users.setPasswordHash(user.id, 'new-hash');

        expect((await database.users.findById(user.id))?.passwordHash).toBe(
          'new-hash',
        );
      });

      it('should remove everything that belonged to a deleted user', async () => {
        const user = await addUser(database, 'anna');
        await database.sessions.create({
          tokenHash: 'token',
          userId: user.id,
          createdAt: NOW,
          expiresAt: LATER,
        });
        await database.documents.write(user.id, DOCUMENT, null, NOW);
        await database.snapshots.keepCurrent(user.id, DAY, NOW, LATER);

        await database.users.delete(user.id);

        expect(await database.users.findById(user.id)).toBeNull();
        expect(await database.sessions.find('token', NOW)).toBeNull();
        expect(await database.documents.read(user.id)).toBeNull();
        expect(await database.snapshots.listDays(user.id)).toEqual([]);
      });
    });

    describe('sessions', () => {
      it('should find a session until it expires', async () => {
        const user = await addUser(database, 'anna');
        const session = {
          tokenHash: 'token',
          userId: user.id,
          createdAt: NOW,
          expiresAt: LATER,
        };
        await database.sessions.create(session);

        expect(await database.sessions.find('token', NOW)).toEqual(session);
        expect(await database.sessions.find('token', LATER)).toBeNull();
      });

      it('should move the expiry', async () => {
        const user = await addUser(database, 'anna');
        await addSession(database, 'token', user.id, LATER);

        await database.sessions.setExpiry('token', MUCH_LATER);

        expect(
          (await database.sessions.find('token', LATER))?.expiresAt,
        ).toEqual(MUCH_LATER);
      });

      it('should delete one session', async () => {
        const user = await addUser(database, 'anna');
        await addSession(database, 'one', user.id, LATER);
        await addSession(database, 'two', user.id, LATER);

        await database.sessions.delete('one');

        expect(await database.sessions.find('one', NOW)).toBeNull();
        expect(await database.sessions.find('two', NOW)).not.toBeNull();
      });

      it('should delete all sessions of one user', async () => {
        const anna = await addUser(database, 'anna');
        const ben = await addUser(database, 'ben');
        await addSession(database, 'anna-phone', anna.id, LATER);
        await addSession(database, 'anna-laptop', anna.id, LATER);
        await addSession(database, 'ben-phone', ben.id, LATER);

        await database.sessions.deleteForUser(anna.id);

        expect(await database.sessions.find('anna-phone', NOW)).toBeNull();
        expect(await database.sessions.find('anna-laptop', NOW)).toBeNull();
        expect(await database.sessions.find('ben-phone', NOW)).not.toBeNull();
      });

      it('should delete only the expired sessions of a user', async () => {
        const user = await addUser(database, 'anna');
        await addSession(database, 'old', user.id, LATER);
        await addSession(database, 'new', user.id, MUCH_LATER);

        await database.sessions.deleteExpired(user.id, LATER);

        expect(await database.sessions.find('new', NOW)).not.toBeNull();
        await database.sessions.setExpiry('old', MUCH_LATER);
        expect(await database.sessions.find('old', NOW)).toBeNull();
      });
    });

    describe('documents', () => {
      it('should have nothing before the first save', async () => {
        const user = await addUser(database, 'anna');

        expect(await database.documents.readVersion(user.id)).toBeNull();
        expect(await database.documents.read(user.id)).toBeNull();
      });

      it('should give back the first document saved', async () => {
        const user = await addUser(database, 'anna');

        await database.documents.write(user.id, DOCUMENT, null, NOW);

        expect(await database.documents.read(user.id)).toEqual(DOCUMENT);
        expect(await database.documents.readVersion(user.id)).toBe(
          DOCUMENT.version,
        );
      });

      it('should replace a document that is at the expected version', async () => {
        const user = await addUser(database, 'anna');
        await database.documents.write(user.id, DOCUMENT, null, NOW);

        await database.documents.write(
          user.id,
          CHANGED_DOCUMENT,
          DOCUMENT.version,
          LATER,
        );

        expect(await database.documents.read(user.id)).toEqual(
          CHANGED_DOCUMENT,
        );
      });

      it('should refuse a write from an older version and keep the saved one', async () => {
        const user = await addUser(database, 'anna');
        await database.documents.write(user.id, DOCUMENT, null, NOW);

        await expect(
          database.documents.write(user.id, CHANGED_DOCUMENT, 'stale', LATER),
        ).rejects.toBeInstanceOf(VersionConflictError);
        expect(await database.documents.read(user.id)).toEqual(DOCUMENT);
      });

      it('should refuse a first write when a document already exists', async () => {
        const user = await addUser(database, 'anna');
        await database.documents.write(user.id, DOCUMENT, null, NOW);

        await expect(
          database.documents.write(user.id, CHANGED_DOCUMENT, null, LATER),
        ).rejects.toBeInstanceOf(VersionConflictError);
      });

      it('should let only one of two writes from the same version win', async () => {
        const user = await addUser(database, 'anna');
        await database.documents.write(user.id, DOCUMENT, null, NOW);

        const results = await Promise.allSettled([
          database.documents.write(
            user.id,
            { body: '{"device":1}', version: 'from-one' },
            DOCUMENT.version,
            LATER,
          ),
          database.documents.write(
            user.id,
            { body: '{"device":2}', version: 'from-two' },
            DOCUMENT.version,
            LATER,
          ),
        ]);

        const statuses = results.map(({ status }) => status).sort();
        expect(statuses).toEqual(['fulfilled', 'rejected']);
      });

      it('should keep a large document exactly as it was', async () => {
        const user = await addUser(database, 'anna');
        const body = JSON.stringify({ note: 'Kč € 🍞 '.repeat(400_000) });

        await database.documents.write(
          user.id,
          { body, version: 'large' },
          null,
          NOW,
        );

        expect((await database.documents.read(user.id))?.body).toBe(body);
      });

      it('should keep the documents of different users apart', async () => {
        const anna = await addUser(database, 'anna');
        const ben = await addUser(database, 'ben');

        await database.documents.write(anna.id, DOCUMENT, null, NOW);

        expect(await database.documents.read(ben.id)).toBeNull();
      });
    });

    describe('snapshots', () => {
      it('should keep one copy a day, the first one', async () => {
        const user = await addUser(database, 'anna');
        await database.documents.write(user.id, DOCUMENT, null, NOW);
        const isFirstCopied = await database.snapshots.keepCurrent(
          user.id,
          DAY,
          NOW,
          LATER,
        );
        await database.documents.write(
          user.id,
          CHANGED_DOCUMENT,
          DOCUMENT.version,
          NOW,
        );

        const isSecondCopied = await database.snapshots.keepCurrent(
          user.id,
          DAY,
          NOW,
          LATER,
        );

        expect([isFirstCopied, isSecondCopied]).toEqual([true, false]);
        expect(await database.snapshots.read(user.id, DAY)).toBe(DOCUMENT.body);
      });

      it('should make no copy when there is no document', async () => {
        const user = await addUser(database, 'anna');

        expect(
          await database.snapshots.keepCurrent(user.id, DAY, NOW, LATER),
        ).toBe(false);
      });

      it('should list the days with a copy, newest first', async () => {
        const user = await addUser(database, 'anna');
        await database.documents.write(user.id, DOCUMENT, null, NOW);
        await database.snapshots.keepCurrent(user.id, '2026-11-23', NOW, LATER);
        await database.snapshots.keepCurrent(user.id, '2026-11-25', NOW, LATER);
        await database.snapshots.keepCurrent(user.id, '2026-11-24', NOW, LATER);

        expect(await database.snapshots.listDays(user.id)).toEqual([
          '2026-11-25',
          '2026-11-24',
          '2026-11-23',
        ]);
      });

      it('should delete only the expired copies of that user', async () => {
        const anna = await addUser(database, 'anna');
        const ben = await addUser(database, 'ben');
        await database.documents.write(anna.id, DOCUMENT, null, NOW);
        await database.documents.write(ben.id, DOCUMENT, null, NOW);
        await database.snapshots.keepCurrent(anna.id, '2026-11-23', NOW, LATER);
        await database.snapshots.keepCurrent(
          anna.id,
          '2026-11-24',
          NOW,
          MUCH_LATER,
        );
        await database.snapshots.keepCurrent(ben.id, '2026-11-23', NOW, LATER);

        await database.snapshots.deleteExpired(anna.id, LATER);

        expect(await database.snapshots.listDays(anna.id)).toEqual([
          '2026-11-24',
        ]);
        expect(await database.snapshots.listDays(ben.id)).toEqual([
          '2026-11-23',
        ]);
      });
    });

    describe('rate limits', () => {
      it('should count up within one window', async () => {
        await database.rateLimits.increment('key', NOW, BEFORE);

        const count = await database.rateLimits.increment('key', LATER, BEFORE);

        expect(count).toEqual({ count: 2, windowStartedAt: NOW });
      });

      it('should start over once the window has passed', async () => {
        await database.rateLimits.increment('key', NOW, BEFORE);
        await database.rateLimits.increment('key', NOW, BEFORE);

        const count = await database.rateLimits.increment(
          'key',
          MUCH_LATER,
          LATER,
        );

        expect(count).toEqual({ count: 1, windowStartedAt: MUCH_LATER });
      });

      it('should read the counts of several keys', async () => {
        await database.rateLimits.increment('one', NOW, BEFORE);
        await database.rateLimits.increment('two', NOW, BEFORE);
        await database.rateLimits.increment('two', NOW, BEFORE);

        const counts = await database.rateLimits.read(['one', 'two', 'three']);

        expect(counts).toEqual(
          new Map([
            ['one', { count: 1, windowStartedAt: NOW }],
            ['two', { count: 2, windowStartedAt: NOW }],
          ]),
        );
      });

      it('should forget a count that is reset', async () => {
        await database.rateLimits.increment('key', NOW, BEFORE);

        await database.rateLimits.reset('key');

        expect(await database.rateLimits.read(['key'])).toEqual(new Map());
      });

      it('should delete counts whose window started before a time', async () => {
        await database.rateLimits.increment('old', NOW, BEFORE);
        await database.rateLimits.increment('new', LATER, BEFORE);

        await database.rateLimits.deleteStale(LATER);

        expect([
          ...(await database.rateLimits.read(['old', 'new'])).keys(),
        ]).toEqual(['new']);
      });
    });
  });
}

const BEFORE = new Date('2026-11-24T09:00:00.000Z');
const NOW = new Date('2026-11-24T10:00:00.000Z');
const LATER = new Date('2026-11-24T11:00:00.000Z');
const MUCH_LATER = new Date('2026-12-24T10:00:00.000Z');
const DAY = '2026-11-24';
const DOCUMENT = { body: '{"app":"money-manager"}', version: 'first' };
const CHANGED_DOCUMENT = {
  body: '{"app":"money-manager","currency":"EUR"}',
  version: 'second',
};

async function addUser(database: Database, username: string): Promise<User> {
  const user = {
    id: randomUUID(),
    username,
    passwordHash: 'hash',
    createdAt: NOW,
  };
  await database.users.create(user);
  return user;
}

async function addSession(
  database: Database,
  tokenHash: string,
  userId: string,
  expiresAt: Date,
): Promise<void> {
  await database.sessions.create({
    tokenHash,
    userId,
    createdAt: NOW,
    expiresAt,
  });
}
