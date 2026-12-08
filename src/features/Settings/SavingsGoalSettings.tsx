import * as React from 'react';
import { css, cx } from '@emotion/css';
import { Button, ButtonVariant } from '../../components/Button/Button';
import { ProgressBar } from '../../components/ProgressBar/ProgressBar';
import {
  useCategories,
  useSettings,
  useStore,
  useTransactions,
} from '../../components/StoreProvider/StoreProvider';
import {
  ToastTone,
  useToast,
} from '../../components/ToastProvider/ToastProvider';
import { parseTypedAmount, toAmountText } from '../../utilities/amountInput';
import { formatMonth } from '../../utilities/dates';
import {
  formatEvery,
  formatPeriod,
  getDaysInMonth,
  getGoalProgress,
  getMonthShare,
  GoalStatus,
  isSamePeriod,
  MAX_CUSTOM_DAYS,
  PRESET_PERIODS,
  type GoalProgress,
  type MonthBudget,
} from '../../utilities/goal';
import { formatMoney, getCurrencySymbol } from '../../utilities/money';
import { TABULAR_STYLE, TEXT_INPUT_STYLE } from '../../utilities/styles';
import { formatCount } from '../../utilities/text';
import {
  PeriodUnit,
  type GoalPeriod,
  type SavingsGoal,
} from '../../utilities/types';
import { useToday } from '../../utilities/useToday';
import { SettingsSection } from './SettingsSection';

const CUSTOM_CHOICE = PRESET_PERIODS.length;

/** A new goal starts on 30 days, the closest to a month. */
const DEFAULT_CHOICE = PRESET_PERIODS.findIndex(
  ({ unit, count }) => unit === PeriodUnit.Day && count === 30,
);

interface MonthProgressProps {
  progress: Exclude<GoalProgress, { status: GoalStatus.Off }>;
  month: string;
  currency: string;
}

interface GoalFormProps {
  savedGoal: SavingsGoal | null;
  currency: string;
  month: string;
  daysInMonth: number;
}

/** The period only sets the pace: each month keeps its share of the goal. */
export const SavingsGoalSettings: React.FC = () => {
  const transactions = useTransactions();
  const categories = useCategories();
  const { currency, savingsGoal } = useSettings();
  const today = useToday();
  const progress = getGoalProgress(
    transactions,
    categories,
    savingsGoal,
    today,
  );
  const month = formatMonth(today);

  return (
    <>
      {progress.status !== GoalStatus.Off && (
        <SettingsSection title={month}>
          <MonthProgress
            progress={progress}
            month={month}
            currency={currency}
          />
        </SettingsSection>
      )}
      <SettingsSection title='Goal'>
        <GoalForm
          // Starts over when the goal changes, also from another device.
          key={getGoalKey(savingsGoal)}
          savedGoal={savingsGoal}
          currency={currency}
          month={month}
          daysInMonth={getDaysInMonth(today)}
        />
      </SettingsSection>
    </>
  );
};

const MonthProgress: React.FC<MonthProgressProps> = ({
  progress,
  month,
  currency,
}) => {
  if (progress.status === GoalStatus.WaitingForIncome) {
    return (
      <p className={styles.note}>
        {month} keeps {formatMoney(progress.toSave, currency)} for the goal. It
        starts once income for {month} is added, and the Add screen then shows
        how much is left to spend.
      </p>
    );
  }
  const { income, spent, toSave, left } = progress;
  const isOver = left < 0;
  const budget = income - toSave;

  return (
    <>
      <p className={styles.headline}>
        <span className={cx(styles.left, TABULAR_STYLE, isOver && styles.over)}>
          {formatMoney(Math.abs(left), currency)}
        </span>
        <span className={styles.leftLabel}>
          {isOver ? 'over budget' : `left to spend in ${month}`}
        </span>
      </p>
      <ProgressBar
        ratio={budget > 0 ? spent / budget : 1}
        label={`Spent of what ${month} allows`}
        className={isOver ? styles.over : undefined}
      />
      <dl className={styles.rows}>
        <div className={styles.row}>
          <dt>Income</dt>
          <dd className={TABULAR_STYLE}>{formatMoney(income, currency)}</dd>
        </div>
        <div className={styles.row}>
          <dt>To save</dt>
          <dd className={TABULAR_STYLE}>−{formatMoney(toSave, currency)}</dd>
        </div>
        <div className={styles.row}>
          <dt>Spent</dt>
          <dd className={TABULAR_STYLE}>−{formatMoney(spent, currency)}</dd>
        </div>
      </dl>
      <p className={styles.note}>{getAdvice(progress, currency)}</p>
    </>
  );
};

const GoalForm: React.FC<GoalFormProps> = ({
  savedGoal,
  currency,
  month,
  daysInMonth,
}) => {
  const store = useStore();
  const showToast = useToast();
  const errorId = React.useId();
  const [amountText, setAmountText] = React.useState(
    savedGoal === null ? '' : toAmountText(savedGoal.amount),
  );
  const [choice, setChoice] = React.useState(() => getChoice(savedGoal));
  const [customDaysText, setCustomDaysText] = React.useState(
    savedGoal !== null && getChoice(savedGoal) === CUSTOM_CHOICE
      ? String(savedGoal.period.count)
      : '',
  );
  const [error, setError] = React.useState<string | undefined>(undefined);
  const amount = parseTypedAmount(amountText);
  const period =
    choice === CUSTOM_CHOICE
      ? parseCustomDays(customDaysText)
      : PRESET_PERIODS[choice];
  const goal =
    amount !== undefined && period !== undefined
      ? { amount, period }
      : undefined;
  const isUnchanged =
    goal !== undefined &&
    savedGoal !== null &&
    goal.amount === savedGoal.amount &&
    isSamePeriod(goal.period, savedGoal.period);

  const saveGoal = (savingsGoal: SavingsGoal | null, message: string): void => {
    showToast(
      store.updateSettings({ savingsGoal })
        ? { message }
        : {
            message: 'Could not save. Storage may be full.',
            tone: ToastTone.Danger,
          },
    );
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (amount === undefined) {
      setError('Enter an amount, for example 500.');
      return;
    }
    if (period === undefined) {
      setError(`Enter a number of days from 1 to ${MAX_CUSTOM_DAYS}.`);
      return;
    }
    saveGoal({ amount, period }, 'Goal saved');
  };

  return (
    <form className={styles.form} noValidate onSubmit={handleSubmit}>
      <p className={styles.note}>
        How much do you want to save, and over how long? Each month then keeps
        its share, and the Add screen shows what is left to spend.
      </p>
      <div className={styles.fields}>
        <span className={styles.symbol} aria-hidden='true'>
          {getCurrencySymbol(currency)}
        </span>
        <input
          type='text'
          inputMode='decimal'
          className={cx(TEXT_INPUT_STYLE, styles.input)}
          value={amountText}
          placeholder='500'
          aria-label='Amount to save'
          aria-invalid={error !== undefined && amount === undefined}
          aria-describedby={error === undefined ? undefined : errorId}
          autoComplete='off'
          enterKeyHint='done'
          onChange={(event) => {
            setAmountText(event.target.value);
            setError(undefined);
          }}
        />
      </div>
      <div role='radiogroup' aria-label='Every' className={styles.periods}>
        {[...PRESET_PERIODS.map(formatPeriod), 'Custom'].map((label, index) => (
          <button
            key={label}
            type='button'
            role='radio'
            aria-checked={choice === index}
            className={cx(styles.period, choice === index && styles.selected)}
            onClick={() => {
              setChoice(index);
              setError(undefined);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {choice === CUSTOM_CHOICE && (
        <label className={styles.fields}>
          <input
            type='text'
            inputMode='numeric'
            className={cx(TEXT_INPUT_STYLE, styles.daysInput)}
            value={customDaysText}
            placeholder='14'
            aria-label='Number of days'
            aria-invalid={error !== undefined && period === undefined}
            autoComplete='off'
            enterKeyHint='done'
            onChange={(event) => {
              setCustomDaysText(event.target.value);
              setError(undefined);
            }}
          />
          <span className={styles.note}>days</span>
        </label>
      )}
      {goal !== undefined && (
        <p className={styles.note}>
          {formatMoney(goal.amount, currency)} {formatEvery(goal.period)} is{' '}
          {formatMoney(getMonthShare(goal, daysInMonth), currency)} in {month}.
        </p>
      )}
      {error !== undefined && (
        <p id={errorId} role='alert' className={styles.error}>
          {error}
        </p>
      )}
      <Button
        type='submit'
        variant={ButtonVariant.Primary}
        disabled={amountText.trim() === '' || isUnchanged}
      >
        Save
      </Button>
      {savedGoal !== null && (
        <Button onClick={() => saveGoal(null, 'Goal removed')}>
          Remove goal
        </Button>
      )}
    </form>
  );
};

function getAdvice(budget: MonthBudget, currency: string): string {
  const { income, spent, toSave, left, perDay, daysLeft } = budget;
  if (left > 0) {
    return `That is about ${formatMoney(perDay, currency)} a day for the ${formatCount(daysLeft, 'day')} left.`;
  }
  if (left === 0) {
    return 'Everything else this month goes to the goal.';
  }
  if (income <= toSave) {
    return 'This month’s income is less than its share of the goal.';
  }
  if (spent >= income) {
    return 'Spending is now above this month’s income.';
  }
  return `You can still save ${formatMoney(income - spent, currency)} of the ${formatMoney(toSave, currency)} this month should keep.`;
}

function getChoice(goal: SavingsGoal | null): number {
  if (goal === null) {
    return DEFAULT_CHOICE;
  }
  const index = PRESET_PERIODS.findIndex((period) =>
    isSamePeriod(period, goal.period),
  );
  return index === -1 ? CUSTOM_CHOICE : index;
}

function parseCustomDays(text: string): GoalPeriod | undefined {
  const count = Number(text.trim());
  return DAYS_PATTERN.test(text.trim()) &&
    count >= 1 &&
    count <= MAX_CUSTOM_DAYS
    ? { unit: PeriodUnit.Day, count }
    : undefined;
}

const DAYS_PATTERN = /^\d+$/;

function getGoalKey(goal: SavingsGoal | null): string {
  return goal === null
    ? 'none'
    : `${goal.amount}-${goal.period.unit}-${goal.period.count}`;
}

const styles = {
  note: css`
    color: var(--color-fg-secondary);
    font-size: 13px;
  `,
  headline: css`
    display: flex;
    flex-direction: column;
    gap: 2px;
  `,
  left: css`
    font-size: 28px;
    font-weight: 600;
    line-height: 1.1;
    letter-spacing: -0.04em;
  `,
  leftLabel: css`
    color: var(--color-fg-secondary);
    font-size: 13px;
  `,
  over: css`
    color: var(--color-danger);
  `,
  rows: css`
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 14px;
  `,
  row: css`
    display: flex;
    justify-content: space-between;
    gap: 12px;

    & dt {
      color: var(--color-fg-secondary);
    }
  `,
  form: css`
    display: flex;
    flex-direction: column;
    gap: 12px;
  `,
  fields: css`
    display: flex;
    align-items: center;
    gap: 8px;
  `,
  symbol: css`
    flex-shrink: 0;
    color: var(--color-fg-secondary);
    font-size: 16px;
    font-weight: 500;
  `,
  input: css`
    flex: 1;
  `,
  daysInput: css`
    width: 96px;
  `,
  periods: css`
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  `,
  period: css`
    height: 32px;
    padding: 0 12px;
    border: 1px solid var(--color-border);
    border-radius: 16px;
    color: var(--color-fg-secondary);
    font-size: 13px;
    font-weight: 500;
    transition:
      background-color 120ms ease,
      border-color 120ms ease,
      color 120ms ease;
  `,
  selected: css`
    border-color: var(--color-fg);
    background: var(--color-surface-raised);
    color: var(--color-fg);
  `,
  error: css`
    color: var(--color-danger);
    font-size: 13px;
  `,
};
