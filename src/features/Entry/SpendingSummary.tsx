import * as React from 'react';
import { css, cx } from '@emotion/css';
import {
  useCategories,
  useSettings,
  useTransactions,
} from '../../components/StoreProvider/StoreProvider';
import { getBucketIndex, sumBucket } from '../../utilities/aggregation';
import type { CategoryCatalog } from '../../utilities/categories';
import { formatMonth, getBucketStart } from '../../utilities/dates';
import { getGoalProgress, GoalStatus } from '../../utilities/goal';
import { formatMoney } from '../../utilities/money';
import { TABULAR_STYLE } from '../../utilities/styles';
import {
  Granularity,
  TransactionKind,
  type DayKey,
  type Transaction,
} from '../../utilities/types';
import { useToday } from '../../utilities/useToday';

export const SpendingSummary: React.FC = () => {
  const transactions = useTransactions();
  const categories = useCategories();
  const { currency, savingsGoal } = useSettings();
  const today = useToday();

  const spentToday = getSpent(transactions, categories, Granularity.Day, today);
  const goal = getGoalProgress(transactions, categories, savingsGoal, today);

  return (
    <p className={styles.root}>
      <span>
        Today{' '}
        <strong className={cx(styles.value, TABULAR_STYLE)}>
          {formatMoney(spentToday, currency)}
        </strong>
      </span>
      <span className={styles.separator} aria-hidden='true'>
        ·
      </span>
      {goal.status === GoalStatus.Active ? (
        <span>
          <strong
            className={cx(
              styles.value,
              TABULAR_STYLE,
              goal.left < 0 && styles.over,
            )}
          >
            {formatMoney(Math.abs(goal.left), currency)}
          </strong>{' '}
          {goal.left < 0 ? 'over budget' : 'left to spend'}
        </span>
      ) : (
        <span>
          {formatMonth(today)}{' '}
          <strong className={cx(styles.value, TABULAR_STYLE)}>
            {formatMoney(
              getSpent(transactions, categories, Granularity.Month, today),
              currency,
            )}
          </strong>
        </span>
      )}
    </p>
  );
};

const styles = {
  root: css`
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 4px 10px;
  `,
  value: css`
    color: var(--color-fg);
    font-weight: 600;
  `,
  over: css`
    color: var(--color-danger);
  `,
  separator: css`
    color: var(--color-fg-tertiary);
  `,
};

function getSpent(
  transactions: ReadonlyArray<Transaction>,
  categories: CategoryCatalog,
  granularity: Granularity,
  today: DayKey,
): number {
  const totals = getBucketIndex(transactions, granularity).get(
    getBucketStart(today, granularity),
  );
  const expenseIds = categories.byKind[TransactionKind.Expense].map(
    ({ id }) => id,
  );
  return sumBucket(totals, expenseIds).amount;
}
