import { describe, expect, it } from 'vitest';
import { createTransaction } from '../test/mocks/transaction';
import { createCatalog } from './categories';
import {
  formatEvery,
  formatPeriod,
  getGoalProgress,
  getMonthShare,
  GoalStatus,
  parseSavingsGoal,
} from './goal';
import { PeriodUnit, TransactionKind, type SavingsGoal } from './types';

const TODAY = 20261210;
const CATEGORIES = createCatalog([
  { id: 1000, kind: TransactionKind.Income, label: 'Bonus', icon: 'gift' },
]);
const SALARY = createTransaction({
  id: 'salary',
  day: 20261201,
  categoryId: 10,
  amount: 300000,
});
const MONTHLY_GOAL: SavingsGoal = {
  amount: 50000,
  period: { unit: PeriodUnit.Month, count: 1 },
};

describe('getGoalProgress', () => {
  it('should be off without a goal', () => {
    expect(getGoalProgress([SALARY], CATEGORIES, null, TODAY)).toEqual({
      status: GoalStatus.Off,
    });
  });

  it('should wait for this month’s income', () => {
    const lastMonthSalary = { ...SALARY, day: 20261101 };

    expect(
      getGoalProgress([lastMonthSalary], CATEGORIES, MONTHLY_GOAL, TODAY),
    ).toEqual({ status: GoalStatus.WaitingForIncome, toSave: 50000 });
  });

  it('should leave the income minus the month’s share and what was spent', () => {
    const transactions = [
      SALARY,
      createTransaction({ id: 'rent', day: 20261202, amount: 150000 }),
      createTransaction({ id: 'old', day: 20261130, amount: 99999 }),
    ];

    expect(
      getGoalProgress(transactions, CATEGORIES, MONTHLY_GOAL, TODAY),
    ).toEqual({
      status: GoalStatus.Active,
      income: 300000,
      spent: 150000,
      toSave: 50000,
      left: 100000,
      daysLeft: 22,
      perDay: 4545,
    });
  });

  it('should take this month’s share of a goal counted in days', () => {
    const weekly = {
      amount: 10000,
      period: { unit: PeriodUnit.Day, count: 7 },
    };

    expect(getGoalProgress([SALARY], CATEGORIES, weekly, TODAY)).toMatchObject({
      toSave: 44286,
      left: 255714,
    });
  });

  it('should count every kind of income, custom ones too', () => {
    const bonus = createTransaction({
      id: 'bonus',
      day: 20261205,
      categoryId: 1000,
      amount: 20000,
    });

    expect(
      getGoalProgress([SALARY, bonus], CATEGORIES, MONTHLY_GOAL, TODAY),
    ).toMatchObject({ income: 320000, left: 270000 });
  });

  it('should go below zero once more was spent than allowed', () => {
    const transactions = [
      SALARY,
      createTransaction({ id: 'car', day: 20261203, amount: 280000 }),
    ];

    expect(
      getGoalProgress(transactions, CATEGORIES, MONTHLY_GOAL, TODAY),
    ).toMatchObject({ left: -30000, perDay: 0 });
  });

  it('should count the last day of the month as one day left', () => {
    expect(
      getGoalProgress([SALARY], CATEGORIES, MONTHLY_GOAL, 20261231),
    ).toMatchObject({ daysLeft: 1, perDay: 250000 });
  });
});

describe('getMonthShare', () => {
  it.each([
    ['1 day, in a 30-day month', 1000, PeriodUnit.Day, 1, 30, 30000],
    ['7 days, in a 31-day month', 10000, PeriodUnit.Day, 7, 31, 44286],
    ['30 days, in a 30-day month', 50000, PeriodUnit.Day, 30, 30, 50000],
    ['3 months', 150000, PeriodUnit.Month, 3, 31, 50000],
    ['1 year', 600000, PeriodUnit.Month, 12, 28, 50000],
  ])('should share a goal of %s', (_name, amount, unit, count, days, share) => {
    expect(getMonthShare({ amount, period: { unit, count } }, days)).toBe(
      share,
    );
  });
});

describe('periods', () => {
  it.each([
    [PeriodUnit.Day, 1, '1 day', 'every day'],
    [PeriodUnit.Day, 7, '7 days', 'every 7 days'],
    [PeriodUnit.Month, 3, '3 months', 'every 3 months'],
    [PeriodUnit.Month, 12, '1 year', 'every year'],
  ])('should name %s × %i as %j and %j', (unit, count, name, everyName) => {
    expect(formatPeriod({ unit, count })).toBe(name);
    expect(formatEvery({ unit, count })).toBe(everyName);
  });
});

describe('parseSavingsGoal', () => {
  it('should read a saved goal', () => {
    expect(parseSavingsGoal(MONTHLY_GOAL)).toEqual(MONTHLY_GOAL);
  });

  it.each([
    ['nothing', undefined],
    ['an amount from before periods', 50000],
    ['a negative amount', { amount: -5, period: { unit: 'day', count: 7 } }],
    ['an unknown unit', { amount: 500, period: { unit: 'week', count: 1 } }],
    ['zero days', { amount: 500, period: { unit: 'day', count: 0 } }],
    ['too many days', { amount: 500, period: { unit: 'day', count: 400 } }],
    ['too many months', { amount: 500, period: { unit: 'month', count: 13 } }],
  ])('should ignore %s', (_name, value) => {
    expect(parseSavingsGoal(value)).toBeNull();
  });
});
