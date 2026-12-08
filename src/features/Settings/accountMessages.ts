import {
  AccountError,
  AccountFailure,
} from '../../utilities/sync/accountClient';
import { formatCount } from '../../utilities/text';

/** What to tell the user when signing in or checking a password failed. */
export function getAccountErrorMessage(error: unknown): string {
  if (!(error instanceof AccountError)) {
    console.error('Account request failed', error);
    return 'Something went wrong. Try again.';
  }
  switch (error.failure) {
    case AccountFailure.InvalidCredentials:
      return 'The username or password is not right.';
    case AccountFailure.TooManyAttempts:
      return getTooManyAttemptsMessage(error.retryAfterSeconds);
    case AccountFailure.Unauthorized:
      return 'Your sign-in has expired. Sign in again first.';
    case AccountFailure.Unavailable:
      return 'Cloud sync is not set up at this address.';
    case AccountFailure.Offline:
      return 'Could not reach the server. Check your connection.';
    case AccountFailure.Unknown:
      return 'Something went wrong. Try again.';
  }
}

function getTooManyAttemptsMessage(
  retryAfterSeconds: number | undefined,
): string {
  if (retryAfterSeconds === undefined) {
    return 'Too many attempts. Try again later.';
  }
  const minutes = Math.max(
    1,
    Math.ceil(retryAfterSeconds / SECONDS_PER_MINUTE),
  );
  return `Too many attempts. Try again in ${formatCount(minutes, 'minute')}.`;
}

const SECONDS_PER_MINUTE = 60;
