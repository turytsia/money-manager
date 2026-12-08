import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import {
  createMemoryCloud,
  TEST_PASSWORD,
  TEST_USERNAME,
} from './test/mocks/memoryCloud';
import { createProviders, Providers } from './test/Providers';

describe('App', () => {
  beforeEach(() => {
    // Only the date is fixed (to Monday, 23 November 2026); timers stay real.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 23, 12));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should not allow adding before an amount is typed', () => {
    render(<App />, { wrapper: Providers });

    expect(screen.getByRole('button', { name: 'Add expense' })).toBeDisabled();
  });

  describe('when an amount is typed and a category is picked', () => {
    it('should save the expense and clear the form for the next one', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      await addExpense(user);

      expect(screen.getByText('Added $12.50 to Groceries')).toBeVisible();
      expect(screen.getByRole('status', { name: 'Amount' })).toHaveTextContent(
        '$0',
      );
      expect(
        JSON.parse(localStorage.getItem('mm:tx:202611') ?? '')[0].slice(1),
      ).toEqual([23, 2, 1250]);
    });

    it('should list the expense under today in Activity', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      await addExpense(user);
      await user.click(screen.getByRole('button', { name: 'Activity' }));

      expect(screen.getByRole('heading', { name: 'Today' })).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Groceries, $12.50' }),
      ).toBeVisible();
    });

    it('should total it for the current month in Insights', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      await addExpense(user);
      await user.click(screen.getByRole('button', { name: 'Insights' }));

      const insights = screen.getByRole('region', { name: 'Insights' });
      expect(
        within(insights).getByRole('heading', { name: 'November 2026' }),
      ).toBeVisible();
      const spent = within(insights).getByRole('list', {
        name: 'Spent by category',
      });
      expect(within(spent).getByRole('listitem')).toHaveTextContent(
        'Groceries$12.50100%',
      );
    });

    it('should not confirm it again after a visit to another tab', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      await addExpense(user);

      expect(screen.getByText('Saved')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Activity' }));
      await user.click(screen.getByRole('button', { name: 'Add' }));

      await waitFor(() =>
        expect(screen.queryByText('Saved')).not.toBeInTheDocument(),
      );
    });
  });

  describe('when Undo is pressed right after adding', () => {
    it('should remove the expense again', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      await addExpense(user);
      await user.click(screen.getByRole('button', { name: 'Undo' }));

      expect(localStorage.getItem('mm:tx:202611')).toBeNull();
    });
  });

  describe('when a saved transaction is opened', () => {
    it('should save a changed amount', async () => {
      const user = userEvent.setup();
      localStorage.setItem('mm:tx:202611', '[["a1",23,2,1250]]');
      render(<App />, { wrapper: Providers });

      await user.click(screen.getByRole('button', { name: 'Activity' }));
      await user.click(
        screen.getByRole('button', { name: 'Groceries, $12.50' }),
      );
      const dialog = screen.getByRole('dialog', { name: 'Edit transaction' });
      await user.click(
        within(dialog).getByRole('button', { name: 'Delete last digit' }),
      );
      await user.click(within(dialog).getByRole('button', { name: '9' }));
      await user.click(
        within(dialog).getByRole('button', { name: 'Save changes' }),
      );

      expect(localStorage.getItem('mm:tx:202611')).toBe('[["a1",23,2,1259]]');
    });

    it('should delete it and put it back on Undo', async () => {
      const user = userEvent.setup();
      localStorage.setItem('mm:tx:202611', '[["a1",23,2,1250]]');
      render(<App />, { wrapper: Providers });

      await user.click(screen.getByRole('button', { name: 'Activity' }));
      await user.click(
        screen.getByRole('button', { name: 'Groceries, $12.50' }),
      );
      const dialog = screen.getByRole('dialog', { name: 'Edit transaction' });
      await user.click(
        within(dialog).getByRole('button', { name: 'Delete transaction' }),
      );
      // The test browser does not run animations, so end the closing one here.
      fireEvent.animationEnd(dialog);

      expect(localStorage.getItem('mm:tx:202611')).toBeNull();
      expect(
        screen.queryByRole('dialog', { name: 'Edit transaction' }),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Undo' }));

      expect(localStorage.getItem('mm:tx:202611')).toBe('[["a1",23,2,1250]]');
    });
  });

  describe('when a category is picked in Activity', () => {
    it('should list only its transactions until All is tapped', async () => {
      const user = userEvent.setup();
      localStorage.setItem(
        'mm:tx:202611',
        '[["a1",23,2,1250],["a2",22,1,800],["a3",20,1,300]]',
      );
      render(<App />, { wrapper: Providers });

      await user.click(screen.getByRole('button', { name: 'Activity' }));
      const filter = screen.getByRole('group', { name: 'Filter by category' });
      await user.click(within(filter).getByRole('button', { name: 'Food' }));

      expect(
        within(filter).getByRole('button', { name: 'Food' }),
      ).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByText('2 transactions')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Food, $8' })).toBeVisible();
      expect(
        screen.queryByRole('button', { name: 'Groceries, $12.50' }),
      ).not.toBeInTheDocument();

      await user.click(within(filter).getByRole('button', { name: 'All' }));

      expect(screen.getByText('3 transactions')).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Groceries, $12.50' }),
      ).toBeVisible();
    });

    it('should list the transactions of every picked category', async () => {
      const user = userEvent.setup();
      localStorage.setItem(
        'mm:tx:202611',
        '[["a1",23,2,1250],["a2",22,1,800],["a3",20,3,300]]',
      );
      render(<App />, { wrapper: Providers });

      await user.click(screen.getByRole('button', { name: 'Activity' }));
      const filter = screen.getByRole('group', { name: 'Filter by category' });
      await user.click(within(filter).getByRole('button', { name: 'Food' }));
      await user.click(
        within(filter).getByRole('button', { name: 'Transport' }),
      );

      expect(screen.getByRole('button', { name: 'Food, $8' })).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Transport, $3' }),
      ).toBeVisible();
      expect(
        screen.queryByRole('button', { name: 'Groceries, $12.50' }),
      ).not.toBeInTheDocument();
    });
  });

  describe('when all data is erased in Settings', () => {
    it('should only ask for approval while sync is off', async () => {
      const user = userEvent.setup();
      localStorage.setItem('mm:tx:202611', '[["a1",23,2,1250]]');
      render(<App />, { wrapper: Providers });

      await openSettings(user, 'Data');
      await user.click(screen.getByRole('button', { name: 'Erase all data' }));
      const dialog = screen.getByRole('dialog', { name: 'Erase all data' });

      expect(
        within(dialog).queryByLabelText('Password'),
      ).not.toBeInTheDocument();

      await user.click(
        within(dialog).getByRole('button', { name: 'Erase everything' }),
      );

      expect(screen.getByText('All data erased')).toBeVisible();
      expect(localStorage.getItem('mm:tx:202611')).toBeNull();
    });

    describe('while cloud sync is on', () => {
      it('should keep the data when the password is wrong', async () => {
        const user = userEvent.setup();
        localStorage.setItem('mm:tx:202611', '[["a1",23,2,1250]]');
        render(<App />, { wrapper: createProviders(createMemoryCloud()) });

        await signInToSync(user);
        await user.click(
          screen.getByRole('button', { name: 'Erase all data' }),
        );
        const dialog = screen.getByRole('dialog', { name: 'Erase all data' });
        const eraseButton = within(dialog).getByRole('button', {
          name: 'Erase everything',
        });

        expect(eraseButton).toBeDisabled();

        await user.type(within(dialog).getByLabelText('Password'), 'nope');
        await user.click(eraseButton);

        expect(await within(dialog).findByRole('alert')).toHaveTextContent(
          'That password is not right.',
        );
        expect(localStorage.getItem('mm:tx:202611')).toBe('[["a1",23,2,1250]]');
      });

      it('should erase everything with the password', async () => {
        const user = userEvent.setup();
        localStorage.setItem('mm:tx:202611', '[["a1",23,2,1250]]');
        render(<App />, { wrapper: createProviders(createMemoryCloud()) });

        await signInToSync(user);
        await user.click(
          screen.getByRole('button', { name: 'Erase all data' }),
        );
        const dialog = screen.getByRole('dialog', { name: 'Erase all data' });
        await user.type(
          within(dialog).getByLabelText('Password'),
          TEST_PASSWORD,
        );
        await user.click(
          within(dialog).getByRole('button', { name: 'Erase everything' }),
        );

        expect(await screen.findByText('All data erased')).toBeVisible();
        expect(localStorage.getItem('mm:tx:202611')).toBeNull();
      });

      it('should keep the data when the password cannot be checked', async () => {
        const user = userEvent.setup();
        const cloud = createMemoryCloud();
        localStorage.setItem('mm:tx:202611', '[["a1",23,2,1250]]');
        render(<App />, { wrapper: createProviders(cloud) });

        await signInToSync(user);
        cloud.setOnline(false);
        await user.click(
          screen.getByRole('button', { name: 'Erase all data' }),
        );
        const dialog = screen.getByRole('dialog', { name: 'Erase all data' });
        await user.type(
          within(dialog).getByLabelText('Password'),
          TEST_PASSWORD,
        );
        await user.click(
          within(dialog).getByRole('button', { name: 'Erase everything' }),
        );

        expect(await within(dialog).findByRole('alert')).toHaveTextContent(
          'Could not reach the server. Check your connection.',
        );
        expect(localStorage.getItem('mm:tx:202611')).toBe('[["a1",23,2,1250]]');
      });
    });
  });

  describe('when a backup file is imported in Settings', () => {
    it('should add its transactions after confirmation', async () => {
      const user = userEvent.setup();
      const backup = new File(
        [
          JSON.stringify({
            app: 'money-manager',
            version: 1,
            currency: 'EUR',
            transactions: [
              { id: 'b1', date: '2026-10-05', category: 'food', amount: 8 },
            ],
          }),
        ],
        'backup.json',
        { type: 'application/json' },
      );
      render(<App />, { wrapper: Providers });

      await openSettings(user, 'Data');
      await user.upload(screen.getByLabelText('Backup file'), backup);
      const dialog = await screen.findByRole('dialog', {
        name: 'Import backup',
      });
      await user.click(within(dialog).getByRole('button', { name: 'Import' }));

      expect(screen.getByText('Imported 1 transaction')).toBeVisible();
      expect(localStorage.getItem('mm:tx:202610')).toBe('[["b1",5,1,800]]');

      await user.click(
        screen.getByRole('button', { name: 'Back to Settings' }),
      );
      await user.click(screen.getByRole('button', { name: 'Appearance' }));

      expect(screen.getByRole('combobox')).toHaveValue('EUR');
    });
  });

  describe('when a category is created while adding an expense', () => {
    it('should select the new category and save the expense in it', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      await user.click(screen.getByRole('button', { name: 'Edit categories' }));
      const manager = screen.getByRole('dialog', { name: 'Categories' });
      await user.click(
        within(manager).getByRole('button', { name: 'New category' }),
      );
      const editor = screen.getByRole('dialog', { name: 'New category' });
      await user.type(within(editor).getByLabelText('Name'), 'Pets');
      await user.click(within(editor).getByRole('radio', { name: 'Dog' }));
      await user.click(within(editor).getByRole('button', { name: 'Save' }));
      fireEvent.animationEnd(editor);
      await user.click(within(manager).getByRole('button', { name: 'Done' }));
      fireEvent.animationEnd(manager);

      expect(screen.getByRole('radio', { name: 'Pets' })).toBeChecked();

      await user.click(screen.getByRole('button', { name: '7' }));
      await user.click(screen.getByRole('button', { name: 'Add expense' }));

      expect(screen.getByText('Added $7 to Pets')).toBeVisible();
      const [category] = JSON.parse(
        localStorage.getItem('mm:categories') ?? '',
      );
      expect(category).toMatchObject({
        kind: 'expense',
        label: 'Pets',
        icon: 'dog',
      });
      expect(
        JSON.parse(localStorage.getItem('mm:tx:202611') ?? '')[0].slice(1),
      ).toEqual([23, category.id, 700]);
    });

    it('should not allow a name that is already taken', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      await user.click(screen.getByRole('button', { name: 'Edit categories' }));
      await user.click(screen.getByRole('button', { name: 'New category' }));
      const editor = screen.getByRole('dialog', { name: 'New category' });
      await user.type(within(editor).getByLabelText('Name'), 'food');
      await user.click(within(editor).getByRole('button', { name: 'Save' }));

      expect(within(editor).getByRole('alert')).toHaveTextContent(
        'A category with this name already exists',
      );
      expect(localStorage.getItem('mm:categories')).toBeNull();
    });
  });

  describe('when a category is turned off', () => {
    it('should no longer be offered when adding', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      await user.click(screen.getByRole('button', { name: 'Edit categories' }));
      const manager = screen.getByRole('dialog', { name: 'Categories' });
      await user.click(
        within(manager).getByRole('switch', { name: 'Show Transport' }),
      );
      await user.click(within(manager).getByRole('button', { name: 'Done' }));
      fireEvent.animationEnd(manager);

      expect(
        screen.queryByRole('radio', { name: 'Transport' }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'Food' })).toBeVisible();
      expect(localStorage.getItem('mm:hidden')).toBe('[3]');
    });

    it('should keep the last category of a type on', async () => {
      const user = userEvent.setup();
      localStorage.setItem('mm:hidden', '[2,3,4,5,6,7,8]');
      render(<App />, { wrapper: Providers });

      await user.click(screen.getByRole('button', { name: 'Edit categories' }));
      const manager = screen.getByRole('dialog', { name: 'Categories' });

      expect(
        within(manager).getByRole('switch', { name: 'Show Food' }),
      ).toBeDisabled();
      expect(
        within(manager).getByRole('switch', { name: 'Show Groceries' }),
      ).toBeEnabled();
    });

    it('should not list a category called Other', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      expect(
        screen.queryByRole('radio', { name: 'Other' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('radio', { name: 'Uncategorized' }),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Edit categories' }));
      const manager = screen.getByRole('dialog', { name: 'Categories' });

      expect(within(manager).queryByText('Other')).not.toBeInTheDocument();
      expect(
        within(manager).queryByText('Uncategorized'),
      ).not.toBeInTheDocument();
    });

    it('should still show on a transaction that already has it', async () => {
      const user = userEvent.setup();
      localStorage.setItem('mm:hidden', '[3]');
      localStorage.setItem('mm:tx:202611', '[["a1",23,3,1250]]');
      render(<App />, { wrapper: Providers });

      await user.click(screen.getByRole('button', { name: 'Activity' }));
      await user.click(
        screen.getByRole('button', { name: 'Transport, $12.50' }),
      );
      const dialog = screen.getByRole('dialog', { name: 'Edit transaction' });

      expect(
        within(dialog).getByRole('radio', { name: 'Transport' }),
      ).toBeChecked();
    });
  });

  describe('when a custom category is deleted', () => {
    it('should keep its transactions as Uncategorized', async () => {
      const user = userEvent.setup();
      localStorage.setItem(
        'mm:categories',
        '[{"id":1000,"kind":"expense","label":"Pets","icon":"dog"}]',
      );
      localStorage.setItem('mm:tx:202611', '[["a1",23,1000,700]]');
      render(<App />, { wrapper: Providers });

      await user.click(screen.getByRole('button', { name: 'Edit categories' }));
      const manager = screen.getByRole('dialog', { name: 'Categories' });
      await user.click(
        within(manager).getByRole('button', { name: 'Edit Pets' }),
      );
      const editor = screen.getByRole('dialog', { name: 'Edit category' });
      await user.click(
        within(editor).getByRole('button', { name: 'Delete category' }),
      );

      expect(
        within(editor).getByText(
          /Its 1 transaction will be kept as Uncategorized/,
        ),
      ).toBeVisible();

      await user.click(
        within(editor).getByRole('button', { name: 'Delete category' }),
      );

      expect(screen.getByText('Deleted Pets')).toBeVisible();
      expect(localStorage.getItem('mm:categories')).toBeNull();
      expect(localStorage.getItem('mm:tx:202611')).toBe('[["a1",23,9,700]]');
    });
  });

  describe('Settings', () => {
    it('should group settings into pages and come back from one', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      await openSettings(user, 'Appearance');

      expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();

      await user.click(
        screen.getByRole('button', { name: 'Back to Settings' }),
      );

      expect(screen.getByRole('button', { name: 'Goals' })).toBeVisible();
      expect(screen.queryByText('Install on iPhone')).not.toBeInTheDocument();
    });
  });

  describe('when a savings goal is set in Settings', () => {
    it('should show how much is left to spend once the month has income', async () => {
      const user = userEvent.setup();
      localStorage.setItem(
        'mm:tx:202611',
        '[["s1",1,10,300000],["a1",23,2,1250]]',
      );
      render(<App />, { wrapper: Providers });

      await setGoal(user, '500');

      expect(screen.getByText('left to spend in November')).toBeVisible();
      expect(
        screen.getByText('That is about $310.93 a day for the 8 days left.'),
      ).toBeVisible();

      await user.click(screen.getByRole('button', { name: 'Add' }));

      expect(getSpendingSummary()).toHaveTextContent('$2,487.50 left to spend');
    });

    it('should wait for the month’s income before it starts', async () => {
      const user = userEvent.setup();
      localStorage.setItem('mm:tx:202611', '[["a1",23,2,1250]]');
      render(<App />, { wrapper: Providers });

      await setGoal(user, '500');

      expect(
        screen.getByText(/starts once income for November is added/),
      ).toBeVisible();

      await user.click(screen.getByRole('button', { name: 'Add' }));

      expect(getSpendingSummary()).toHaveTextContent('November $12.50');
    });

    it('should say by how much spending went over', async () => {
      const user = userEvent.setup();
      localStorage.setItem(
        'mm:tx:202611',
        '[["s1",1,10,60000],["a1",23,2,20000]]',
      );
      render(<App />, { wrapper: Providers });

      await setGoal(user, '500');
      await user.click(screen.getByRole('button', { name: 'Add' }));

      expect(getSpendingSummary()).toHaveTextContent('$100 over budget');
    });

    it('should show the month total again once the goal is removed', async () => {
      const user = userEvent.setup();
      localStorage.setItem(
        'mm:tx:202611',
        '[["s1",1,10,300000],["a1",23,2,1250]]',
      );
      render(<App />, { wrapper: Providers });

      await setGoal(user, '500');
      await user.click(screen.getByRole('button', { name: 'Remove goal' }));
      await screen.findByText('Goal removed');
      await user.click(screen.getByRole('button', { name: 'Add' }));

      expect(getSpendingSummary()).toHaveTextContent('November $12.50');
    });

    it('should take this month’s share of a goal over a year', async () => {
      const user = userEvent.setup();
      localStorage.setItem(
        'mm:tx:202611',
        '[["s1",1,10,300000],["a1",23,2,1250]]',
      );
      render(<App />, { wrapper: Providers });

      await setGoal(user, '6000', '1 year');

      expect(
        screen.getByText('$6,000 every year is $500 in November.'),
      ).toBeVisible();

      await user.click(screen.getByRole('button', { name: 'Add' }));

      expect(getSpendingSummary()).toHaveTextContent('$2,487.50 left to spend');
    });

    it('should take a custom number of days', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      await openSavingsGoal(user);
      await user.type(screen.getByLabelText('Amount to save'), '250');
      await user.click(screen.getByRole('radio', { name: 'Custom' }));
      await user.type(screen.getByLabelText('Number of days'), '400');
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Enter a number of days from 1 to 365.',
      );

      await user.clear(screen.getByLabelText('Number of days'));
      await user.type(screen.getByLabelText('Number of days'), '15');

      expect(
        screen.getByText('$250 every 15 days is $500 in November.'),
      ).toBeVisible();

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Goal saved')).toBeVisible();
      expect(
        JSON.parse(localStorage.getItem('mm:settings') ?? '{}'),
      ).toMatchObject({
        savingsGoal: { amount: 25000, period: { unit: 'day', count: 15 } },
      });
    });

    it('should not save text that is not an amount', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: Providers });

      await openSavingsGoal(user);
      await user.type(screen.getByLabelText('Amount to save'), 'a lot');
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Enter an amount, for example 500.',
      );
      expect(localStorage.getItem('mm:settings')).toBeNull();
    });
  });

  describe('when signing in to cloud sync in Settings', () => {
    it('should send the data on this device to the cloud', async () => {
      const user = userEvent.setup();
      const cloud = createMemoryCloud();
      localStorage.setItem('mm:tx:202611', '[["a1",23,2,1250]]');
      render(<App />, { wrapper: createProviders(cloud) });

      await signInToSync(user);

      expect(screen.getByText('Up to date')).toBeVisible();
      expect(screen.getByText(`Signed in as ${TEST_USERNAME}`)).toBeVisible();
      expect(cloud.getDocument()).toMatchObject({
        transactions: [
          { id: 'a1', date: '2026-11-23', category: 'groceries', amount: 12.5 },
        ],
      });
    });

    it('should bring back the data kept in the cloud', async () => {
      const user = userEvent.setup();
      const cloud = createMemoryCloud();
      cloud.saveFromOtherDevice({
        app: 'money-manager',
        version: 2,
        currency: 'USD',
        transactions: [
          { id: 'r1', date: '2026-11-23', category: 'food', amount: 8 },
        ],
      });
      render(<App />, { wrapper: createProviders(cloud) });

      await signInToSync(user);
      await user.click(screen.getByRole('button', { name: 'Activity' }));

      expect(screen.getByRole('button', { name: 'Food, $8' })).toBeVisible();
    });

    it('should say so when the password is wrong', async () => {
      const user = userEvent.setup();
      render(<App />, { wrapper: createProviders(createMemoryCloud()) });

      await openSettings(user, 'Data');
      await user.type(screen.getByLabelText('Username'), TEST_USERNAME);
      await user.type(screen.getByLabelText('Password'), 'wrong');
      await user.click(screen.getByRole('button', { name: 'Sign in' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The username or password is not right.',
      );
      expect(localStorage.getItem('mm:sync')).toBeNull();
    });

    it('should stop syncing and end the session when signing out', async () => {
      const user = userEvent.setup();
      const cloud = createMemoryCloud();
      localStorage.setItem('mm:tx:202611', '[["a1",23,2,1250]]');
      render(<App />, { wrapper: createProviders(cloud) });

      await signInToSync(user);
      await user.click(screen.getByRole('button', { name: 'Sign out' }));

      expect(screen.getByLabelText('Username')).toBeVisible();
      expect(localStorage.getItem('mm:sync')).toBeNull();
      expect(localStorage.getItem('mm:tx:202611')).toBe('[["a1",23,2,1250]]');
      expect(cloud.getSignedOutTokens()).toEqual(['session-1']);
    });

    it('should ask a device from before accounts to sign in, keeping its data', async () => {
      const user = userEvent.setup();
      const cloud = createMemoryCloud();
      localStorage.setItem('mm:tx:202611', '[["a1",23,2,1250]]');
      localStorage.setItem(
        'mm:sync',
        JSON.stringify({ token: 'old', version: 'old', syncedAt: 1 }),
      );
      render(<App />, { wrapper: createProviders(cloud) });

      await signInToSync(user);

      expect(cloud.getDocument()).toMatchObject({
        transactions: [{ id: 'a1' }],
      });
    });

    describe('and the session has ended', () => {
      it('should sign in again and still send a deletion made meanwhile', async () => {
        const user = userEvent.setup();
        const cloud = createMemoryCloud();
        localStorage.setItem('mm:tx:202611', '[["a1",23,2,1250]]');
        render(<App />, { wrapper: createProviders(cloud) });
        await signInToSync(user);
        cloud.revokeSessions();

        await user.click(screen.getByRole('button', { name: 'Activity' }));
        await user.click(
          screen.getByRole('button', { name: 'Groceries, $12.50' }),
        );
        const dialog = screen.getByRole('dialog', { name: 'Edit transaction' });
        await user.click(
          within(dialog).getByRole('button', { name: 'Delete transaction' }),
        );
        fireEvent.animationEnd(dialog);
        await user.click(screen.getByRole('button', { name: 'Settings' }));
        await user.click(screen.getByRole('button', { name: 'Sync now' }));

        expect(
          await screen.findByText('Your sign-in has expired'),
        ).toBeVisible();

        await user.type(screen.getByLabelText('Password'), TEST_PASSWORD);
        await user.click(screen.getByRole('button', { name: 'Sign in' }));

        expect(await screen.findByText('Up to date')).toBeVisible();
        expect(cloud.getDocument()).toMatchObject({ transactions: [] });
      });
    });
  });
});

function getSpendingSummary(): HTMLElement {
  return screen.getByText(
    (_content, element) =>
      element?.tagName === 'P' &&
      (element.textContent ?? '').startsWith('Today'),
  );
}

async function openSettings(user: UserEvent, page: string): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  await user.click(screen.getByRole('button', { name: page }));
}

async function openSavingsGoal(user: UserEvent): Promise<void> {
  await openSettings(user, 'Goals');
  await user.click(screen.getByRole('button', { name: 'Savings goal' }));
}

/** Saves a savings goal, over 30 days unless another period is given. */
async function setGoal(
  user: UserEvent,
  amount: string,
  period?: string,
): Promise<void> {
  await openSavingsGoal(user);
  await user.type(screen.getByLabelText('Amount to save'), amount);
  if (period) {
    await user.click(screen.getByRole('radio', { name: period }));
  }
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText('Goal saved');
}

/** Opens Settings and signs in to cloud sync as anna. */
async function signInToSync(user: UserEvent): Promise<void> {
  await openSettings(user, 'Data');
  await user.type(screen.getByLabelText('Username'), TEST_USERNAME);
  await user.type(screen.getByLabelText('Password'), TEST_PASSWORD);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByText('Cloud sync is on');
}

async function addExpense(user: UserEvent): Promise<void> {
  await user.click(screen.getByRole('button', { name: '1' }));
  await user.click(screen.getByRole('button', { name: '2' }));
  await user.click(screen.getByRole('button', { name: 'Decimal point' }));
  await user.click(screen.getByRole('button', { name: '5' }));
  await user.click(screen.getByRole('radio', { name: 'Groceries' }));
  await user.click(screen.getByRole('button', { name: 'Add expense' }));
}
