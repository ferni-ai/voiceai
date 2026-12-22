/** "Your Year with Ferni" Visualization - thin facade orchestrating lifecycle, styles, and views. */

import { t } from '../i18n/index.js';
import { getUserId } from '../utils/api.js';
import { createYourYearError } from './your-year-states.js';
import { createLogger } from '../utils/logger.js';
import { createEmptyState } from './components/empty-state.js';
import { animateYourYearIn, animateYourYearOut } from './your-year-with-ferni/animations.js';
import { loadYearData } from './your-year-with-ferni/data-loader.js';
import { getYourYearSectionStyles } from './your-year-with-ferni/styles-sections.js';
import { getYourYearShellStyles } from './your-year-with-ferni/styles-shell.js';
import type {
  CommitmentSummary,
  DayData,
  DreamProgress,
  EmotionalMoment,
  Milestone,
  PersonaGradient,
  RelationshipGrowth,
  TeamUnlock,
  TopicSummary,
  YearData,
  YearStats,
  YourYearCssTokens,
} from './your-year-with-ferni/types.js';
import { renderEmptyStateMarkup, renderFullYearMarkup } from './your-year-with-ferni/views.js';

export type {
  CommitmentSummary,
  DayData,
  DreamProgress,
  EmotionalMoment,
  Milestone,
  RelationshipGrowth,
  TeamUnlock,
  TopicSummary,
  YearData,
  YearStats,
};

const log = createLogger('YourYearWithFerni');

const MODAL_ANIMATION_DELAY_MS = 100;

const YOUR_YEAR_CSS_TOKENS: YourYearCssTokens = {
  backdropBg: `rgba(44, 37, 32, 0.4)`,
  bgElevated: 'var(--color-bg-elevated, #FFFFFF)',
  bgTertiary: 'var(--color-bg-tertiary, #EFEBE4)',
  bgSecondary: 'var(--color-bg-secondary, #F5F2ED)',
  bgPrimary: 'var(--color-bg-primary, #FAF8F5)',
  borderSubtle: 'var(--color-border-subtle, rgba(29, 27, 24, 0.06))',
  borderDefault: 'var(--color-border-default, rgba(29, 27, 24, 0.12))',
  textPrimary: 'var(--color-text-primary, #1D1B18)',
  textSecondary: 'var(--color-text-secondary, #4A4641)',
  textTertiary: 'var(--color-text-tertiary, #6B665F)',
  textMuted: 'var(--color-text-muted, #8A847C)',
  focusRing: 'var(--focus-ring, 0 0 0 3px rgba(61, 90, 69, 0.16))',
  shadowSm: 'var(--shadow-sm, 0 1px 3px rgba(29, 27, 24, 0.06))',
  durFast: 'var(--duration-fast, 150ms)',
  easeOutFallback: 'var(--ease-out, cubic-bezier(0, 0, 0.2, 1))',
  fs11: '11px',
  ferniColor: 'var(--color-ferni, #4A6741)',
  ferniSubtle15: 'var(--color-ferni-subtle, rgba(74, 103, 65, 0.15))',
  heatmapLevel2: `rgba(74, 103, 65, 0.35)`,
  heatmapLevel3: `rgba(74, 103, 65, 0.55)`,
  timelineDotShadow: `0 0 0 3px var(--color-ferni-subtle, rgba(74, 103, 65, 0.2))`,
  dreamAchievedBg: 'var(--color-ferni-subtle, rgba(74, 103, 65, 0.08))',
  dreamAchievedBorder: 'var(--color-ferni-border, rgba(74, 103, 65, 0.2))',
  avatarGradStart: `#5a8060`,
  avatarGradEnd: `#3d5a35`,
  avatarRingStroke: `rgba(74, 103, 65, 0.2)`,
};

const FERNI_GRAD: PersonaGradient = {
  light: `#4a6741`,
  dark: `#3d5a35`,
  ring: `rgba(74, 103, 65, 0.28)`,
};
const MAYA_GRAD: PersonaGradient = {
  light: `#a67a6a`,
  dark: `#8a635a`,
  ring: `rgba(166, 122, 106, 0.28)`,
};
const PETER_GRAD: PersonaGradient = {
  light: `#3a6b73`,
  dark: `#2d5359`,
  ring: `rgba(58, 107, 115, 0.28)`,
};
const JORDAN_GRAD: PersonaGradient = {
  light: `#c4856a`,
  dark: `#a86d55`,
  ring: `rgba(196, 133, 106, 0.28)`,
};
const ALEX_GRAD: PersonaGradient = {
  light: `#5a6b8a`,
  dark: `#4a5a73`,
  ring: `rgba(90, 107, 138, 0.28)`,
};
const NAYAN_GRAD: PersonaGradient = {
  light: `#b8956a`,
  dark: `#9a7a52`,
  ring: `rgba(184, 149, 106, 0.28)`,
};

const PERSONA_GRADIENTS: Record<string, PersonaGradient> = {
  ferni: FERNI_GRAD,
  maya: MAYA_GRAD,
  peter: PETER_GRAD,
  jordan: JORDAN_GRAD,
  alex: ALEX_GRAD,
  nayan: NAYAN_GRAD,
  'maya-santos': MAYA_GRAD,
  'peter-john': PETER_GRAD,
  'jordan-taylor': JORDAN_GRAD,
  'alex-chen': ALEX_GRAD,
  'nayan-patel': NAYAN_GRAD,
};

export class YourYearWithFerni {
  private container: HTMLElement | null = null;
  private data: YearData | null = null;
  private isOpen = false;
  private keydownHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor() {
    this.cleanupOrphaned();
  }

  private cleanupOrphaned(): void {
    document.querySelectorAll('.your-year-overlay').forEach((el) => el.remove());
  }

  /**
   * Open the visualization.
   */
  async open(userId: string | null): Promise<void> {
    if (this.isOpen) return;

    this.isOpen = true;
    log.debug({ userId }, 'Opening Your Year with Ferni');

    // Load data (nobody signed in: no request, the empty state shows; a failed load says so)
    const loaded = userId ? await loadYearData(userId) : null;
    this.data = loaded === 'error' ? null : loaded;

    // Check if user has meaningful data (more than 0 conversations)
    const hasData = this.data && this.data.stats && this.data.stats.totalConversations > 0;

    // Create and show UI (empty state or full visualization)
    if (hasData) {
      this.createUI();
    } else {
      this.createEmptyStateUI(loaded === 'error');
    }
    this.keydownHandler = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') void this.close();
    };
    document.addEventListener('keydown', this.keydownHandler);
    await animateYourYearIn(this.container, MODAL_ANIMATION_DELAY_MS);
  }

  /**
   * Create empty state UI for new users.
   */
  private createEmptyStateUI(failed = false): void {
    this.container = document.createElement('div');
    this.container.className = 'your-year-overlay';

    const retry = (): void => {
      this.container?.remove();
      this.container = null;
      this.isOpen = false;
      void this.open(getUserId());
    };
    const emptyState = failed
      ? createYourYearError(retry)
      : createEmptyState('your-year', {
          actionLabel: t('emptyState.talkToFerni'),
          onAction: () => {
            void this.close();
            window.dispatchEvent(
              new CustomEvent('ferni:start-conversation', {
                detail: { personaId: 'ferni' },
              })
            );
          },
        });
    this.container.innerHTML = renderEmptyStateMarkup(YOUR_YEAR_CSS_TOKENS);

    const emptyContainer = this.container.querySelector('#your-year-empty-container');
    if (emptyContainer) {
      emptyContainer.appendChild(emptyState);
    }

    this.addStyles();

    this.container.querySelector('.your-year-close')?.addEventListener('click', () => this.close());
    this.container
      .querySelector('.your-year-backdrop')
      ?.addEventListener('click', () => this.close());

    document.body.appendChild(this.container);
  }

  /**
   * Close the visualization.
   */
  async close(): Promise<void> {
    const container = this.container;
    if (!this.isOpen || !container) return;
    this.isOpen = false; // before the await, so an overlapping close() bails out
    if (this.keydownHandler) {
      document.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = null;
    }
    await animateYourYearOut(container);
    container.remove();
    if (this.container === container) this.container = null;
  }

  private createUI(): void {
    if (!this.data) return;

    this.container = document.createElement('div');
    this.container.className = 'your-year-overlay';
    this.container.innerHTML = renderFullYearMarkup(
      this.data,
      YOUR_YEAR_CSS_TOKENS,
      PERSONA_GRADIENTS
    );

    this.addStyles();

    this.container.querySelector('.your-year-close')?.addEventListener('click', () => this.close());
    this.container
      .querySelector('.your-year-backdrop')
      ?.addEventListener('click', () => this.close());

    document.body.appendChild(this.container);
  }

  private addStyles(): void {
    if (document.getElementById('your-year-styles')) return;

    const style = document.createElement('style');
    style.id = 'your-year-styles';
    style.textContent =
      getYourYearShellStyles(YOUR_YEAR_CSS_TOKENS) + getYourYearSectionStyles(YOUR_YEAR_CSS_TOKENS);

    document.head.appendChild(style);
  }
}

let instance: YourYearWithFerni | null = null;

export function getYourYearWithFerni(): YourYearWithFerni {
  if (!instance) {
    instance = new YourYearWithFerni();
  }
  return instance;
}

export function openYourYearWithFerni(userId: string | null = getUserId()): Promise<void> {
  return getYourYearWithFerni().open(userId);
}

export function closeYourYearWithFerni(): Promise<void> {
  return getYourYearWithFerni().close();
}
