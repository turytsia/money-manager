/** Usernames are compared in this form, so "Anna " and "anna" are the same. */
export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

/** Says what is wrong with a normalised username, or undefined if nothing is. */
export function getUsernameProblem(username: string): string | undefined {
  return USERNAME_PATTERN.test(username)
    ? undefined
    : 'A username is 3 to 32 characters: lowercase letters, digits, dots, dashes and underscores, starting with a letter or digit.';
}

// ASCII only, so two names that look the same are the same.
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
