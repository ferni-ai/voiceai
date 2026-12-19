/**
 * Activity Dashboard UI
 *
 * @deprecated DEPRECATED: This module is deprecated and will be removed in a future release.
 *
 * The Activity feature has been integrated into the Your Story Dashboard as
 * "What I've Done for You" - a narrative-focused view of care moments.
 *
 * Use showYourStory() from your-story-dashboard.ui.ts instead.
 *
 * Migration guide:
 * - GET /api/story/actions replaces GET /api/actions
 * - GET /api/story/stream replaces the old SSE endpoint
 * - Your Story Dashboard shows actions alongside other insights
 *
 * @module ui/activity
 */

import { DURATION_GENERATED, EASING_GENERATED } from '../config/animation-constants.generated.js';
import { t } from '../i18n/index.js';
import { apiGet } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';
import {
  createActivityFilters,
  createActivityHeader,
  createActivityOfflineBanner,
} from './activity/dom-shell.js';
import { renderActivityError, renderActivityList } from './activity/render-cards.js';
import { ActivityStreamController } from './activity/stream.js';
import { getActivityStyles } from './activity/styles.js';
import type {
  ActionType,
  ActionsResponse,
  ActivityCssTokens,
  FerniAction,
} from './activity/types.js';

const log = createLogger('ActivityUI');

const ACTIVITY_CSS_TOKENS: ActivityCssTokens = {
  durNormal: `${DURATION_GENERATED.NORMAL}ms`,
  durFast: `${DURATION_GENERATED.FAST}ms`,
  easeSpring: EASING_GENERATED.SPRING,
  animPulse: 'pulse 1.5s ease-in-out infinite',
  cWarnSubtle: 'var(--color-semantic-warning-subtle, rgba(255, 193, 7, 0.15))',
  cWarn: 'var(--color-semantic-warning, #ffc107)',
  fs1125: '1.125rem',
  fs0875: '0.875rem',
  fs075: '0.75rem',
  fs08125: '0.8125rem',
};

class ActivityUI {
  private panel: HTMLElement | null = null;
  private content: HTMLElement | null = null;
  private offlineBanner: HTMLElement | null = null;
  private actions: FerniAction[] = [];
  private activeFilter: ActionType | 'all' = 'all';
  private isVisible = false;
  private styleElement: HTMLStyleElement | null = null;
  private readonly stream: ActivityStreamController;

  constructor() {
    this.stream = new ActivityStreamController({
      isVisible: () => this.isVisible,
      onActionEvent: (type, action) => this.applyActionEvent(type, action),
      onNetworkStatusChange: (isOnline) => this.updateOfflineBanner(isOnline),
      onReconnectLoad: () => this.loadActions(),
      log,
    });
  }

  /** Initialize the Activity UI */
  initialize(): void {
    if (this.panel) return;

    this.injectStyles();
    this.createPanel();
    this.attachEventListeners();
    this.stream.setupNetworkListeners();

    log.debug({}, 'Activity UI initialized');
  }

  /** Show the activity panel and load data */
  async show(): Promise<void> {
    if (!this.panel) {
      this.initialize();
    }

    this.isVisible = true;
    this.panel?.classList.add('activity-panel--visible');

    this.stream.connect();
    await this.loadActions();
  }

  /** Hide the activity panel */
  hide(): void {
    this.isVisible = false;
    this.panel?.classList.remove('activity-panel--visible');
    this.stream.disconnect();
  }

  /** Toggle panel visibility */
  toggle(): void {
    if (this.isVisible) {
      this.hide();
    } else {
      void this.show();
    }
  }

  /** Clean up resources */
  destroy(): void {
    this.stream.disconnect();
    this.panel?.remove();
    this.styleElement?.remove();
    this.panel = null;
    this.content = null;
    this.styleElement = null;
  }

  private applyActionEvent(type: string, action: FerniAction): void {
    const existingIndex = this.actions.findIndex((a) => a.id === action.id);
    if (existingIndex >= 0) {
      this.actions[existingIndex] = action;
    } else if (type === 'created') {
      this.actions.unshift(action);
    }

    if (this.isVisible) {
      this.renderActions();
    }
  }

  private updateOfflineBanner(isOnline: boolean): void {
    if (this.offlineBanner) {
      this.offlineBanner.style.display = isOnline ? 'none' : 'flex';
    }
  }

  private injectStyles(): void {
    if (this.styleElement) return;

    this.styleElement = document.createElement('style');
    this.styleElement.textContent = getActivityStyles(ACTIVITY_CSS_TOKENS);
    document.head.appendChild(this.styleElement);
  }

  private createPanel(): void {
    this.panel = document.createElement('aside');
    this.panel.className = 'activity-panel';
    this.panel.setAttribute('role', 'complementary');
    this.panel.setAttribute('aria-label', t('activity.title'));

    this.panel.appendChild(createActivityHeader(() => this.hide()));
    this.panel.appendChild(createActivityFilters(this.activeFilter, (f) => this.setFilter(f)));

    this.offlineBanner = createActivityOfflineBanner();
    this.panel.appendChild(this.offlineBanner);

    this.content = document.createElement('div');
    this.content.className = 'activity-panel__content';
    this.panel.appendChild(this.content);

    document.body.appendChild(this.panel);
  }

  private setFilter(filter: ActionType | 'all'): void {
    this.activeFilter = filter;

    const buttons = this.panel?.querySelectorAll('.activity-filter');
    buttons?.forEach((btn) => {
      const btnFilter = btn.getAttribute('data-filter');
      btn.classList.toggle('activity-filter--active', btnFilter === filter);
    });

    this.renderActions();
  }

  private async loadActions(): Promise<void> {
    if (!this.content) return;

    this.content.innerHTML = '';
    const loading = document.createElement('div');
    loading.className = 'activity-loading';
    loading.textContent = t('activity.loading');
    this.content.appendChild(loading);

    try {
      const response = await apiGet<ActionsResponse>('/api/actions?limit=50');

      if (!response.ok || !response.data) {
        throw new Error(response.error || 'Failed to load actions');
      }

      this.actions = response.data.actions;
      this.renderActions();
    } catch (error) {
      log.error({ error: String(error) }, 'Failed to load actions');
      if (this.content) renderActivityError(this.content);
    }
  }

  private renderActions(): void {
    if (!this.content) return;
    renderActivityList(this.content, this.actions, this.activeFilter);
  }

  private attachEventListeners(): void {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isVisible) {
        this.hide();
      }
    });

    // Keyboard shortcut to toggle (Cmd/Ctrl + Shift + A)
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'A') {
        e.preventDefault();
        this.toggle();
      }
    });
  }
}

let activityUI: ActivityUI | null = null;

/** Get or create the Activity UI singleton */
export function getActivityUI(): ActivityUI {
  if (!activityUI) {
    activityUI = new ActivityUI();
  }
  return activityUI;
}

/**
 * Initialize the Activity UI
 * @deprecated Activity UI is deprecated. Actions are now shown in Your Story.
 */
export function initActivityUI(): void {
  log.debug('initActivityUI called but Activity is deprecated - use Your Story instead');
}

/**
 * Show the Activity panel
 * @deprecated Activity UI is deprecated. Redirects to Your Story dashboard.
 */
export function showActivity(): void {
  log.info('showActivity called - redirecting to Your Story (Activity is deprecated)');

  import('../app/panel-methods.js')
    .then(({ showYourStoryDashboard }) => {
      void showYourStoryDashboard();
    })
    .catch((err) => {
      log.error({ error: String(err) }, 'Failed to redirect to Your Story');
    });
}

/**
 * Hide the Activity panel
 * @deprecated Activity UI is deprecated. Use hideYourStory() instead.
 */
export function hideActivity(): void {
  log.debug('hideActivity called but Activity is deprecated');
}

/**
 * Toggle the Activity panel
 * @deprecated Activity UI is deprecated. Redirects to Your Story dashboard.
 */
export function toggleActivity(): void {
  showActivity();
}
