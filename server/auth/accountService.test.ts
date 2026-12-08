import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ContractDatabase } from '../db/databaseContract.js';
import { createTestDatabase } from '../test/testDatabase.js';
import {
  AccountRuleError,
  createAccountService,
  PasswordCheckStatus,
  SignInStatus,
  type AccountService,
} from './accountService.js';
import { TEST_PASSWORD_COST } from './passwords.js';

const PASSWORD = 'correct horse battery staple';
const ADDRESS = '203.0.113.7';
const START = new Date('2026-11-24T10:00:00Z').getTime();
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

describe('createAccountService', () => {
  let target: ContractDatabase;
  let accounts: AccountService;
  let time: number;

  beforeAll(async () => {
    target = await createTestDatabase();
  });

  afterAll(() => target.database.close());

  beforeEach(async () => {
    await target.reset();
    time = START;
    accounts = createAccountService({
      database: target.database,
      now: () => new Date(time),
      passwordCost: TEST_PASSWORD_COST,
    });
    await accounts.createUser('anna', PASSWORD);
  });

  describe('signIn', () => {
    it('should give a session for the right password', async () => {
      const result = await accounts.signIn('anna', PASSWORD, ADDRESS);

      expect(result).toMatchObject({
        status: SignInStatus.SignedIn,
        token: expect.any(String),
        user: { username: 'anna' },
      });
    });

    it('should give the same answer for a wrong password and an unknown user', async () => {
      const wrongPassword = await accounts.signIn('anna', 'wrong', ADDRESS);
      const unknownUser = await accounts.signIn('nobody', PASSWORD, ADDRESS);

      expect(wrongPassword).toEqual({
        status: SignInStatus.InvalidCredentials,
      });
      expect(unknownUser).toEqual(wrongPassword);
    });

    it('should refuse even the right password after five wrong ones', async () => {
      await failSignIn(5, 'anna');

      const result = await accounts.signIn('anna', PASSWORD, ADDRESS);

      expect(result).toEqual({
        status: SignInStatus.TooManyAttempts,
        retryAfterSeconds: 15 * 60,
      });
    });

    it('should accept the right password again once the wait is over', async () => {
      await failSignIn(5, 'anna');
      time += 15 * MINUTE_MS;

      const result = await accounts.signIn('anna', PASSWORD, ADDRESS);

      expect(result.status).toBe(SignInStatus.SignedIn);
    });

    it('should start counting again after a successful sign-in', async () => {
      await failSignIn(4, 'anna');
      await accounts.signIn('anna', PASSWORD, ADDRESS);
      await failSignIn(4, 'anna');

      const result = await accounts.signIn('anna', PASSWORD, ADDRESS);

      expect(result.status).toBe(SignInStatus.SignedIn);
    });

    it('should stop one address that tries many usernames', async () => {
      for (let index = 0; index < 20; index += 1) {
        await accounts.signIn(`guess${index}`, 'wrong', ADDRESS);
      }

      const result = await accounts.signIn('anna', PASSWORD, ADDRESS);

      expect(result.status).toBe(SignInStatus.TooManyAttempts);
    });
  });

  describe('authenticate', () => {
    it('should find the user of a session', async () => {
      const token = await signIn();

      expect((await accounts.authenticate(token))?.username).toBe('anna');
    });

    it.each([
      ['an unknown token', 'made-up'],
      ['no token', ''],
    ])('should find nobody for %s', async (_description, token) => {
      expect(await accounts.authenticate(token)).toBeNull();
    });

    it('should end a session that was not used for 180 days', async () => {
      const token = await signIn();
      time += 180 * DAY_MS;

      expect(await accounts.authenticate(token)).toBeNull();
    });

    it('should keep a session alive while it is used', async () => {
      const token = await signIn();
      time += 100 * DAY_MS;
      await accounts.authenticate(token);
      time += 150 * DAY_MS;

      expect(await accounts.authenticate(token)).not.toBeNull();
    });

    it('should end a session that signs out', async () => {
      const token = await signIn();

      await accounts.signOut(token);

      expect(await accounts.authenticate(token)).toBeNull();
    });
  });

  describe('checkPassword', () => {
    it('should say whether the password is right', async () => {
      const user = await accounts.findUser('anna');

      expect(await accounts.checkPassword(user!.id, PASSWORD, ADDRESS)).toEqual(
        {
          status: PasswordCheckStatus.Valid,
        },
      );
      expect(await accounts.checkPassword(user!.id, 'wrong', ADDRESS)).toEqual({
        status: PasswordCheckStatus.Invalid,
      });
    });

    it('should count wrong passwords like signing in does', async () => {
      const user = await accounts.findUser('anna');
      await failSignIn(5, 'anna');

      const result = await accounts.checkPassword(user!.id, PASSWORD, ADDRESS);

      expect(result.status).toBe(PasswordCheckStatus.TooManyAttempts);
    });
  });

  describe('managing users', () => {
    it.each([
      ['a username that is not allowed', 'a', PASSWORD],
      ['a short password', 'ben', 'short'],
      ['a name that is taken', 'Anna', PASSWORD],
    ])('should refuse %s', async (_description, username, password) => {
      await expect(
        accounts.createUser(username, password),
      ).rejects.toBeInstanceOf(AccountRuleError);
    });

    it('should sign the user out everywhere when the password changes', async () => {
      const token = await signIn();

      await accounts.setPassword('anna', 'a new long password');

      expect(await accounts.authenticate(token)).toBeNull();
      expect(
        (await accounts.signIn('anna', 'a new long password', ADDRESS)).status,
      ).toBe(SignInStatus.SignedIn);
    });

    it('should remove a deleted user', async () => {
      await accounts.deleteUser('anna');

      expect(await accounts.listUsers()).toEqual([]);
    });

    it('should say when there is no such user', async () => {
      await expect(accounts.deleteUser('nobody')).rejects.toBeInstanceOf(
        AccountRuleError,
      );
    });
  });

  async function signIn(): Promise<string> {
    const result = await accounts.signIn('anna', PASSWORD, ADDRESS);
    return result.status === SignInStatus.SignedIn ? result.token : '';
  }

  async function failSignIn(times: number, username: string): Promise<void> {
    for (let attempt = 0; attempt < times; attempt += 1) {
      await accounts.signIn(username, 'wrong', ADDRESS);
    }
  }
});
