import * as React from 'react';
import { css, cx, keyframes } from '@emotion/css';
import {
  ChevronLeft,
  Database,
  Palette,
  PiggyBank,
  Target,
  type LucideIcon,
} from 'lucide-react';
import { ScreenHeader } from '../../components/ScreenHeader/ScreenHeader';
import { CARD_STYLE, SCREEN_STYLE } from '../../utilities/styles';
import { AppearanceSettings } from './AppearanceSettings';
import { BackupSection } from './BackupSection';
import { EraseSection } from './EraseSection';
import { SavingsGoalSettings } from './SavingsGoalSettings';
import { SyncSection } from './SyncSection';

enum SettingsPage {
  Appearance = 'appearance',
  Data = 'data',
  Goals = 'goals',
  SavingsGoal = 'savings-goal',
}

interface PageDefinition {
  title: string;
  icon: LucideIcon;
}

const PAGES: Readonly<Record<SettingsPage, PageDefinition>> = {
  [SettingsPage.Appearance]: { title: 'Appearance', icon: Palette },
  [SettingsPage.Data]: { title: 'Data', icon: Database },
  [SettingsPage.Goals]: { title: 'Goals', icon: Target },
  [SettingsPage.SavingsGoal]: { title: 'Savings goal', icon: PiggyBank },
};

const HOME_PAGES: ReadonlyArray<SettingsPage> = [
  SettingsPage.Appearance,
  SettingsPage.Data,
  SettingsPage.Goals,
];

const GOAL_PAGES: ReadonlyArray<SettingsPage> = [SettingsPage.SavingsGoal];

interface TileGridProps {
  pages: ReadonlyArray<SettingsPage>;
  onOpen: (page: SettingsPage) => void;
}

interface PageContentProps {
  page: SettingsPage;
  onOpen: (page: SettingsPage) => void;
}

/** The stack of open pages stays while other tabs are visited. */
export const SettingsScreen: React.FC = () => {
  const screen = React.useRef<HTMLElement>(null);
  const [stack, setStack] = React.useState<Array<SettingsPage>>([]);
  const page = stack.at(-1);
  const previousPage = stack.at(-2);
  const backTitle =
    previousPage === undefined ? 'Settings' : PAGES[previousPage].title;

  const openPage = (next: SettingsPage): void => {
    setStack((current) => [...current, next]);
  };

  const goBack = (): void => {
    setStack((current) => current.slice(0, -1));
  };

  // A page opens at its top, not where the previous one was scrolled to.
  React.useLayoutEffect(() => {
    if (screen.current) {
      screen.current.scrollTop = 0;
    }
  }, [page]);

  return (
    <section ref={screen} aria-label='Settings' className={SCREEN_STYLE}>
      {page === undefined ? (
        <div className={styles.page}>
          <ScreenHeader title='Settings' />
          <TileGrid pages={HOME_PAGES} onOpen={openPage} />
          <p className={styles.footer}>Money Manager {__APP_VERSION__}</p>
        </div>
      ) : (
        <div key={page} className={styles.page}>
          <button
            type='button'
            aria-label={`Back to ${backTitle}`}
            className={styles.back}
            onClick={goBack}
          >
            <ChevronLeft size={20} strokeWidth={2} aria-hidden='true' />
            {backTitle}
          </button>
          <ScreenHeader title={PAGES[page].title} />
          <PageContent page={page} onOpen={openPage} />
        </div>
      )}
    </section>
  );
};

const TileGrid: React.FC<TileGridProps> = ({ pages, onOpen }) => {
  return (
    <div className={styles.tiles}>
      {pages.map((page) => {
        const { title, icon: Icon } = PAGES[page];
        return (
          <button
            key={page}
            type='button'
            className={styles.tile}
            onClick={() => onOpen(page)}
          >
            <span className={styles.tileIcon}>
              <Icon size={18} strokeWidth={1.75} aria-hidden='true' />
            </span>
            <span className={styles.tileTitle}>{title}</span>
          </button>
        );
      })}
    </div>
  );
};

const PageContent: React.FC<PageContentProps> = ({ page, onOpen }) => {
  switch (page) {
    case SettingsPage.Appearance:
      return <AppearanceSettings />;
    case SettingsPage.Data:
      return (
        <>
          <SyncSection />
          <BackupSection />
          <EraseSection />
        </>
      );
    case SettingsPage.Goals:
      return <TileGrid pages={GOAL_PAGES} onOpen={onOpen} />;
    case SettingsPage.SavingsGoal:
      return <SavingsGoalSettings />;
  }
};

const PAGE_IN = keyframes`
  from {
    opacity: 0;
    transform: translateY(6px);
  }
`;

const styles = {
  page: css`
    animation: ${PAGE_IN} 200ms var(--ease-out);
  `,
  back: css`
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 32px;
    margin-left: -6px;
    padding-right: 8px;
    color: var(--color-fg-secondary);
    font-size: 15px;
    font-weight: 500;

    &:active {
      color: var(--color-fg);
    }
  `,
  tiles: css`
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  `,
  tile: cx(
    CARD_STYLE,
    css`
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      aspect-ratio: 1;
      min-width: 0;
      padding: 12px;
      text-align: left;
      transition:
        background-color 120ms ease,
        transform 80ms ease;

      &:active {
        background: var(--color-surface-raised);
        transform: scale(0.97);
      }
    `,
  ),
  tileIcon: css`
    display: flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border: 1px solid var(--color-border);
    border-radius: 10px;
    background: var(--color-bg);
  `,
  tileTitle: css`
    font-size: 15px;
    font-weight: 600;
    line-height: 1.2;
    letter-spacing: -0.01em;
  `,
  footer: css`
    margin-top: 24px;
    color: var(--color-fg-tertiary);
    font-family: var(--font-mono);
    font-size: 11px;
    text-align: center;
  `,
};
