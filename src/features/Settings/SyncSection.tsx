import * as React from 'react';
import { css, cx, keyframes } from '@emotion/css';
import { CloudCheck, CloudOff, RefreshCw } from 'lucide-react';
import { Button, ButtonVariant } from '../../components/Button/Button';
import {
  useStore,
  useSyncUsername,
} from '../../components/StoreProvider/StoreProvider';
import {
  useAccountClient,
  useSyncEngine,
  useSyncStatus,
} from '../../components/SyncEngineProvider/SyncEngineProvider';
import { useToast } from '../../components/ToastProvider/ToastProvider';
import { formatDateTime } from '../../utilities/dates';
import { TEXT_INPUT_STYLE } from '../../utilities/styles';
import type {
  AccountClient,
  AccountSession,
} from '../../utilities/sync/accountClient';
import { SyncPhase, type SyncEngine } from '../../utilities/sync/syncEngine';
import { getAccountErrorMessage } from './accountMessages';
import { SettingsSection } from './SettingsSection';

interface SignInFormProps {
  isSigningIn: boolean;
  error: string | undefined;
  onSignIn: (username: string, password: string) => void;
}

interface SyncDetailsProps {
  phase: SyncPhase;
  syncedAt: number | null;
  username: string;
}

interface RenewFormProps {
  username: string;
}

interface StatusIconProps {
  phase: SyncPhase;
}

/**
 * Signs in to cloud sync and out again, and shows what sync is doing. Sync
 * keeps a copy of the data off the phone, so it can be brought back if
 * the phone ever loses it.
 */
export const SyncSection: React.FC = () => {
  const engine = useSyncEngine();
  const accountClient = useAccountClient();
  const showToast = useToast();
  const { phase, syncedAt } = useSyncStatus();
  const username = useSyncUsername();
  const [isSigningIn, setIsSigningIn] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>(undefined);

  const handleSignIn = async (
    enteredUsername: string,
    password: string,
  ): Promise<void> => {
    setIsSigningIn(true);
    setError(undefined);
    const signInError = await signIn(
      accountClient,
      engine,
      enteredUsername,
      password,
    );
    setIsSigningIn(false);
    if (signInError === undefined) {
      showToast({ message: 'Cloud sync is on' });
      return;
    }
    setError(signInError);
  };

  return (
    <SettingsSection title='Cloud sync'>
      {phase === SyncPhase.Off || username === null || isSigningIn ? (
        <SignInForm
          isSigningIn={isSigningIn}
          error={error}
          onSignIn={handleSignIn}
        />
      ) : (
        <SyncDetails phase={phase} syncedAt={syncedAt} username={username} />
      )}
    </SettingsSection>
  );
};

const SignInForm: React.FC<SignInFormProps> = ({
  isSigningIn,
  error,
  onSignIn,
}) => {
  const errorId = React.useId();
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const canSubmit = username.trim() !== '' && password !== '' && !isSigningIn;

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (canSubmit) {
      onSignIn(username, password);
    }
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <p className={styles.note}>
        Keeps a copy of your data in the cloud and brings it back if this phone
        ever loses it. Sign in to turn it on.
      </p>
      <input
        type='text'
        className={TEXT_INPUT_STYLE}
        value={username}
        placeholder='Username'
        aria-label='Username'
        autoComplete='username'
        autoCapitalize='none'
        autoCorrect='off'
        spellCheck={false}
        enterKeyHint='next'
        onChange={(event) => setUsername(event.target.value)}
      />
      <input
        type='password'
        className={TEXT_INPUT_STYLE}
        value={password}
        placeholder='Password'
        aria-label='Password'
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : errorId}
        autoComplete='current-password'
        enterKeyHint='go'
        onChange={(event) => setPassword(event.target.value)}
      />
      <Button
        type='submit'
        variant={ButtonVariant.Primary}
        disabled={!canSubmit}
      >
        {isSigningIn ? 'Signing in…' : 'Sign in'}
      </Button>
      {error !== undefined && (
        <p id={errorId} role='alert' className={styles.error}>
          {error}
        </p>
      )}
    </form>
  );
};

const SyncDetails: React.FC<SyncDetailsProps> = ({
  phase,
  syncedAt,
  username,
}) => {
  const store = useStore();
  const engine = useSyncEngine();
  const accountClient = useAccountClient();
  const isSyncing = phase === SyncPhase.Syncing;
  const isSignInExpired = phase === SyncPhase.Unauthorized;
  const hasProblem =
    isSignInExpired ||
    phase === SyncPhase.Unavailable ||
    phase === SyncPhase.Failed;

  // The data stays on this device. Only the session is ended.
  const handleSignOut = (): void => {
    const token = store.getState().sync?.token;
    engine.disconnect();
    if (token !== undefined) {
      void accountClient.signOut(token);
    }
  };

  return (
    <>
      <div className={styles.status} role='status'>
        <span
          className={cx(
            styles.statusIcon,
            hasProblem && styles.statusIconProblem,
          )}
          aria-hidden='true'
        >
          <StatusIcon phase={phase} />
        </span>
        <span className={styles.statusText}>
          <span className={styles.statusTitle}>{getStatusTitle(phase)}</span>
          <span className={styles.note}>Signed in as {username}</span>
          <span className={styles.note}>
            {syncedAt === null
              ? 'Not synced yet'
              : `Last synced ${formatDateTime(syncedAt)}`}
          </span>
        </span>
      </div>
      {isSignInExpired && <RenewForm username={username} />}
      <div className={styles.actions}>
        {!isSignInExpired && (
          <Button
            isBlock
            disabled={isSyncing}
            onClick={() => void engine.syncNow()}
          >
            Sync now
          </Button>
        )}
        <Button isBlock onClick={handleSignOut}>
          Sign out
        </Button>
      </div>
    </>
  );
};

/**
 * Signs in again after the session ended, for example because the
 * password was changed. Changes not sent yet are kept and sent after.
 */
const RenewForm: React.FC<RenewFormProps> = ({ username }) => {
  const store = useStore();
  const engine = useSyncEngine();
  const accountClient = useAccountClient();
  const errorId = React.useId();
  const [password, setPassword] = React.useState('');
  const [isSigningIn, setIsSigningIn] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>(undefined);

  const handleSubmit = async (
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    if (password === '' || isSigningIn) {
      return;
    }
    setIsSigningIn(true);
    setError(undefined);
    try {
      const session = await accountClient.signIn(username, password);
      store.renewSyncToken(session.token);
      void engine.syncNow();
    } catch (signInError) {
      setError(getAccountErrorMessage(signInError));
    } finally {
      setIsSigningIn(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <p className={styles.note}>
        Enter your password to keep syncing. Your data on this phone is safe
        meanwhile.
      </p>
      <div className={styles.fields}>
        <input
          type='password'
          className={cx(TEXT_INPUT_STYLE, styles.input)}
          value={password}
          placeholder='Password'
          aria-label='Password'
          aria-invalid={error !== undefined}
          aria-describedby={error === undefined ? undefined : errorId}
          autoComplete='current-password'
          enterKeyHint='go'
          onChange={(event) => setPassword(event.target.value)}
        />
        <Button
          type='submit'
          variant={ButtonVariant.Primary}
          disabled={password === '' || isSigningIn}
        >
          {isSigningIn ? 'Signing in…' : 'Sign in'}
        </Button>
      </div>
      {error !== undefined && (
        <p id={errorId} role='alert' className={styles.error}>
          {error}
        </p>
      )}
    </form>
  );
};

/** Signs in and runs the first sync. Returns what went wrong, if anything. */
async function signIn(
  accountClient: AccountClient,
  engine: SyncEngine,
  username: string,
  password: string,
): Promise<string | undefined> {
  let session: AccountSession;
  try {
    session = await accountClient.signIn(username, password);
  } catch (error) {
    return getAccountErrorMessage(error);
  }
  const phase = await engine.connect(session.token, session.username);
  if (phase === SyncPhase.Idle) {
    return undefined;
  }
  // Sync is off again, so the new session is not needed.
  void accountClient.signOut(session.token);
  return getConnectError(phase);
}

function getConnectError(phase: SyncPhase): string {
  switch (phase) {
    case SyncPhase.Unavailable:
      return 'Cloud sync is not set up at this address.';
    case SyncPhase.Offline:
      return 'Could not reach the server. Check your connection.';
    default:
      return 'Could not turn sync on. Try again.';
  }
}

function getStatusTitle(phase: SyncPhase): string {
  switch (phase) {
    case SyncPhase.Syncing:
      return 'Syncing…';
    case SyncPhase.Offline:
      return 'Waiting for a connection';
    case SyncPhase.Unauthorized:
      return 'Your sign-in has expired';
    case SyncPhase.Unavailable:
      return 'Not available at this address';
    case SyncPhase.Failed:
      return 'Could not sync';
    default:
      return 'Up to date';
  }
}

const StatusIcon: React.FC<StatusIconProps> = ({ phase }) => {
  if (phase === SyncPhase.Syncing) {
    return (
      <RefreshCw size={18} strokeWidth={1.75} className={styles.spinning} />
    );
  }
  return phase === SyncPhase.Idle ? (
    <CloudCheck size={18} strokeWidth={1.75} />
  ) : (
    <CloudOff size={18} strokeWidth={1.75} />
  );
};

const SPIN = keyframes`
  to {
    transform: rotate(360deg);
  }
`;

const styles = {
  note: css`
    color: var(--color-fg-secondary);
    font-size: 13px;
  `,
  form: css`
    display: flex;
    flex-direction: column;
    gap: 12px;
  `,
  fields: css`
    display: flex;
    gap: 8px;
  `,
  input: css`
    flex: 1;
  `,
  error: css`
    color: var(--color-danger);
    font-size: 13px;
  `,
  status: css`
    display: flex;
    align-items: center;
    gap: 12px;
  `,
  statusIcon: css`
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border: 1px solid var(--color-border);
    border-radius: 10px;
    background: var(--color-bg);
  `,
  statusIconProblem: css`
    color: var(--color-danger);
  `,
  spinning: css`
    animation: ${SPIN} 900ms linear infinite;
  `,
  statusText: css`
    display: flex;
    flex-direction: column;
    min-width: 0;
  `,
  statusTitle: css`
    font-size: 15px;
    font-weight: 500;
  `,
  actions: css`
    display: flex;
    gap: 8px;
  `,
};
