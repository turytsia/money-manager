import { describe, expect, it } from 'vitest';
import { getUsernameProblem, normalizeUsername } from './usernames.js';

describe('usernames', () => {
  it('should compare names without case and outer spaces', () => {
    expect(normalizeUsername('  Anna ')).toBe('anna');
  });

  it.each(['anna', 'a.b', 'a_b-c', '123', 'x'.repeat(32)])(
    'should allow %s',
    (username) => {
      expect(getUsernameProblem(username)).toBeUndefined();
    },
  );

  it.each(['ab', '.anna', 'an na', 'anna!', 'ánna', 'x'.repeat(33)])(
    'should not allow %s',
    (username) => {
      expect(getUsernameProblem(username)).toEqual(expect.any(String));
    },
  );
});
