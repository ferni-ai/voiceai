/**
 * Your Story Dashboard
 *
 * A narrative-focused dashboard that tells the user's story through
 * 9 cross-platform visualizations, consolidated analytics, and milestones.
 *
 * @module ui/your-story-dashboard
 */

import { t } from '../i18n/index.js';
import { prefersReducedMotion } from '../utils/accessibility.js';
import { apiFetch } from '../utils/api-helpers.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import {
  buildActionsTaken,
  injectActionsTakenStyles,
  type ActionsTakenData,
} from './visualizations/builders/actions-taken.js';
import { toActionsTakenData } from './visualizations/builders/actions-taken-data.js';
import {
  createDeviceAdapter,
  createDeviceContext,
  type YourStoryData,
} from './visualizations/index.js';
import { DURATION } from './visualizations/utils/dom.js';
import { buildLoadingSkeleton, el } from './your-story/dom.js';
import { buildDemoBanner, buildHeader, buildSections } from './your-story/sections.js';
import { injectYourStoryStyles } from './your-story/styles.js';
import { pruneEmptySections } from './your-story-layout.js';
import { buildYourStoryStatus, type YourStoryStatus } from './your-story-status.js';
import { buildPanelCrossLinksElement } from './panel-cross-links.js';
import { mountKeepsakesSection } from './keepsakes-panel.ui.js';

const log = createLogger('YourStoryDashboard');
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

export interface YourStoryCallbacks {
  onClose?: () => void;
}

interface ShowOptions {
  showDemoBanner?: boolean;
}

let instance: YourStoryUI | null = null;

export function getYourStoryUI(): YourStoryUI {
  if (!instance) {
    instance = new YourStoryUI();
  }
  return instance;
}

export function showYourStory(data: YourStoryData, options?: ShowOptions): void {
  getYourStoryUI().show(data, options);
}

export function hideYourStory(): void {
  getYourStoryUI().hide();
}

class YourStoryUI {
  private panel: HTMLElement | null = null;
  private callbacks: YourStoryCallbacks = {};
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;
  private deviceAdapter = createDeviceAdapter();
  private actionsData: ActionsTakenData | null = null;

  setCallbacks(callbacks: YourStoryCallbacks): void {
    this.callbacks = callbacks;
  }

  show(data: YourStoryData, options: ShowOptions = {}): void {
    this.initialize();
    if (!this.panel) return;

    log.debug({ userId: data.userId }, 'Showing Your Story dashboard');

    this.renderContent(data, options);
    this.panel.classList.add('your-story--visible');
    this.isVisible = true;

    trackedTimeout(() => {
      this.panel?.querySelector<HTMLElement>('.your-story__close')?.focus();
    }, 100);
  }

  showLoading(): void {
    this.initialize();
    if (!this.panel) return;

    const content = this.panel.querySelector('.your-story__content');
    if (content) {
      content.textContent = '';
      content.appendChild(buildLoadingSkeleton());
    }

    this.panel.classList.add('your-story--visible');
    this.isVisible = true;
  }

  hide(): void {
    if (!this.panel) return;
    this.panel.classList.remove('your-story--visible');
    this.isVisible = false;
    trackedTimeout(() => this.callbacks.onClose?.(), prefersReducedMotion() ? 0 : DURATION.NORMAL);
  }

  /** Show the empty or error state in place of the dashboard (never demo data). */
  showStatus(kind: YourStoryStatus, onRetry?: () => void): void {
    this.initialize();
    const content = this.panel?.querySelector('.your-story__content');
    if (!this.panel || !content) return;
    content.replaceChildren(buildYourStoryStatus(kind, onRetry));
    this.panel.classList.add('your-story--visible');
    this.isVisible = true;
  }

  destroy(): void {
    _clearAllTimeouts();
    this.hide();
    this.panel?.remove();
    this.styleElement?.remove();
    this.panel = null;
    this.styleElement = null;
    instance = null;
  }

  private initialize(): void {
    if (this.panel?.isConnected) return;
    document.querySelectorAll('.your-story').forEach((e) => e.remove());
    this.styleElement = injectYourStoryStyles();
    this.createPanel();
  }

  private createPanel(): void {
    this.panel = el('div', 'your-story');
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'true');
    this.panel.setAttribute('aria-label', t('yourStory.aria.dashboard'));

    const backdrop = el('div', 'your-story__backdrop');
    backdrop.addEventListener('click', () => this.hide());

    const card = el('div', 'your-story__card');
    const content = el('div', 'your-story__content');
    content.tabIndex = 0;
    card.appendChild(content);

    this.panel.appendChild(backdrop);
    this.panel.appendChild(card);
    document.body.appendChild(this.panel);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isVisible) this.hide();
    });
  }

  private buildHeader(data: YourStoryData): HTMLElement {
    return buildHeader(data, () => this.hide());
  }

  private renderContent(data: YourStoryData, options: ShowOptions): void {
    const content = this.panel?.querySelector('.your-story__content');
    if (!content) return;
    content.textContent = '';

    content.appendChild(this.buildHeader(data));
    if (options.showDemoBanner) {
      content.appendChild(buildDemoBanner());
    }
    content.appendChild(buildSections(data));
    const keepsakesSlot = document.createElement('div');
    keepsakesSlot.className = 'your-story__keepsakes-slot';
    content.appendChild(keepsakesSlot);
    void mountKeepsakesSection(keepsakesSlot);
    this.renderVisualizations(data);
    content.appendChild(buildPanelCrossLinksElement(['hub', 'known', 'trust'], () => this.hide()));

    void this.fetchActionsData();
  }

  private renderVisualizations(data: YourStoryData): void {
    const visualizations = [
      { id: 'viz-energy-rings', type: 'energy-rings' as const, getData: () => data.energyRings },
      { id: 'viz-mood-calendar', type: 'mood-calendar' as const, getData: () => data.moodCalendar },
      { id: 'viz-burnout-gauge', type: 'burnout-gauge' as const, getData: () => data.burnoutGauge },
      { id: 'viz-life-timeline', type: 'life-timeline' as const, getData: () => data.lifeTimeline },
      { id: 'viz-growth-radar', type: 'growth-radar' as const, getData: () => data.growthRadar },
      {
        id: 'viz-emotional-arcs',
        type: 'emotional-arcs' as const,
        getData: () => data.emotionalArcs,
      },
      {
        id: 'viz-relationship-network',
        type: 'relationship-network' as const,
        getData: () => data.relationshipNetwork,
      },
      { id: 'viz-open-loops', type: 'open-loops' as const, getData: () => data.openLoops },
      { id: 'viz-predictions', type: 'predictions' as const, getData: () => data.predictions },
    ];

    for (const viz of visualizations) {
      const container = this.panel?.querySelector(`#${viz.id}`);
      const vizData = viz.getData();
      if (!vizData) container?.remove();
      else if (container) this.deviceAdapter.render(container as HTMLElement, viz.type, vizData);
    }
    if (this.panel) pruneEmptySections(this.panel);
  }

  private async fetchActionsData(): Promise<void> {
    try {
      const response = await apiFetch('/api/story/actions?limit=10');

      if (!response.ok) {
        log.warn({ status: response.status }, 'Failed to fetch actions');
        this.showActionsError();
        return;
      }

      this.actionsData = toActionsTakenData(await response.json());
      this.renderActionsSection();
    } catch (error) {
      log.warn({ error: String(error) }, 'Error fetching actions data');
      this.showActionsError();
    }
  }

  private showActionsError(): void {
    const container = this.panel?.querySelector('#viz-actions-taken');
    if (!container) return;
    container.innerHTML = `<div class="error-state" style="text-align: center; padding: var(--space-8, 32px); color: var(--color-text-muted, #9a8f85);">${t('yourStory.actionsError.message')} <button type="button" style="color: var(--color-ferni-on-surface); background: none; border: none; cursor: pointer; text-decoration: underline;">${t('yourStory.actionsError.retry')}</button></div>`;
    container.querySelector('button')?.addEventListener('click', () => {
      container.innerHTML =
        '<div class="loading-state" style="text-align: center; padding: var(--space-8, 32px); color: var(--color-text-muted, #9a8f85);">' +
        t('common.loading') +
        '</div>';
      void this.fetchActionsData();
    });
  }

  private renderActionsSection(): void {
    if (!this.actionsData || !this.panel) return;

    const container = this.panel.querySelector('#viz-actions-taken');
    if (!container) return;

    injectActionsTakenStyles();
    const context = createDeviceContext();
    buildActionsTaken(container as HTMLElement, this.actionsData, context);
  }
}
