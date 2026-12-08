import { getBucketIndex, sumBucket } from './aggregation';
import type { CategoryCatalog } from './categories';
import { getBucketEnd, getBucketStart } from './dates';
import { formatCount } from './text';
import { isValidAmount } from './transactions';
import {
  Granularity,
  PeriodUnit,
  TransactionKind,
  type DayKey,
  type GoalPeriod,
  type SavingsGoal,
  type Transaction,
} from './types';

export const MAX_CUSTOM_DAYS = 365;

export const PRESET_PERIODS: ReadonlyArray<GoalPeriod> = [
  { unit: PeriodUnit.Day, count: 1 },
  { unit: PeriodUnit.Day, count: 3 },
  { unit: PeriodUnit.Day, count: 7 },
  { unit: PeriodUnit.Day, count: 30 },
  { unit: PeriodUnit.Month, count: 3 },
  { unit: PeriodUnit.Month, count: 12 },
];

const MONTHS_PER_YEAR = 12;

export enum GoalStatus {
  Off = 'off',
  WaitingForIncome = 'waiting-for-income',
  Active = 'active',
}

/** This month's money, in minor units. */
export interface MonthBudget {
  income: number;
  spent: number;
  /** This month's share of the goal. */
  toSave: number;
  /** What can still be spent while keeping the goal. Negative once over. */
  left: number;
  /** `left` spread over the rest of the month. Zero once nothing is left. */
  perDay: number;
  /** Days until the month ends, today included. */
  daysLeft: number;
}

export type GoalProgress =
  | { status: GoalStatus.Off }
  | { status: GoalStatus.WaitingForIncome; toSave: number }
  | ({ status: GoalStatus.Active } & MonthBudget);

/**
 * How this month stands against the savings goal. The goal sets a pace, so
 * each month gets its share of it. Once the month has income, what is left
 * to spend is that income, minus the month's share, minus what was spent.
 */
export function getGoalProgress(
  transactions: ReadonlyArray<Transaction>,
  categories: CategoryCatalog,
  goal: SavingsGoal | null,
  today: DayKey,
): GoalProgress {
  if (goal === null) {
    return { status: GoalStatus.Off };
  }
  const monthStart = getBucketStart(today, Granularity.Month);
  const daysInMonth = getDaysInMonth(today);
  const toSave = getMonthShare(goal, daysInMonth);
  const totals = getBucketIndex(transactions, Granularity.Month).get(
    monthStart,
  );
  const income = sumBucket(
    totals,
    getCategoryIds(categories, TransactionKind.Income),
  ).amount;
  if (income === 0) {
    return { status: GoalStatus.WaitingForIncome, toSave };
  }
  const spent = sumBucket(
    totals,
    getCategoryIds(categories, TransactionKind.Expense),
  ).amount;
  const left = income - toSave - spent;
  const daysLeft = daysInMonth - getDayOfMonth(today) + 1;
  return {
    status: GoalStatus.Active,
    income,
    spent,
    toSave,
    left,
    daysLeft,
    perDay: left > 0 ? Math.floor(left / daysLeft) : 0,
  };
}

/**
 * What a month of `daysInMonth` days must keep. Goals counted in days are
 * spread over days; ones counted in months, over calendar months.
 */
export function getMonthShare(goal: SavingsGoal, daysInMonth: number): number {
  const { unit, count } = goal.period;
  return Math.round(
    unit === PeriodUnit.Month
      ? goal.amount / count
      : (goal.amount * daysInMonth) / count,
  );
}

export function getDaysInMonth(day: DayKey): number {
  const monthStart = getBucketStart(day, Granularity.Month);
  return getDayOfMonth(getBucketEnd(monthStart, Granularity.Month));
}

export function formatPeriod({ unit, count }: GoalPeriod): string {
  if (unit === PeriodUnit.Day) {
    return formatCount(count, 'day');
  }
  return count % MONTHS_PER_YEAR === 0
    ? formatCount(count / MONTHS_PER_YEAR, 'year')
    : formatCount(count, 'month');
}

export function formatEvery(period: GoalPeriod): string {
  const text = formatPeriod(period);
  return text.startsWith('1 ') ? `every ${text.slice(2)}` : `every ${text}`;
}

export function isSamePeriod(first: GoalPeriod, second: GoalPeriod): boolean {
  return first.unit === second.unit && first.count === second.count;
}

export function isValidPeriod(value: unknown): value is GoalPeriod {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { unit, count } = value as Partial<GoalPeriod>;
  return (
    (unit === PeriodUnit.Day || unit === PeriodUnit.Month) &&
    typeof count === 'number' &&
    Number.isInteger(count) &&
    count >= 1 &&
    count <= MAX_COUNTS[unit]
  );
}

const MAX_COUNTS: Readonly<Record<PeriodUnit, number>> = {
  [PeriodUnit.Day]: MAX_CUSTOM_DAYS,
  [PeriodUnit.Month]: MONTHS_PER_YEAR,
};

export function parseSavingsGoal(value: unknown): SavingsGoal | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { amount, period } = value as Partial<SavingsGoal>;
  return isValidAmount(amount) && isValidPeriod(period)
    ? { amount, period: { unit: period.unit, count: period.count } }
    : null;
}

function getCategoryIds(
  categories: CategoryCatalog,
  kind: TransactionKind,
): Array<number> {
  return categories.byKind[kind].map(({ id }) => id);
}

function getDayOfMonth(day: DayKey): number {
  return day % DAY_DIGITS;
}

const DAY_DIGITS = 100;
