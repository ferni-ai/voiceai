/**
 * 🎵 Music Dashboard UI - "Musical You"
 *
 * Thin facade orchestrating the coaching-focused music insights dashboard
 * and delegating section renderers, actions, and verbatim styles to
 * ./music-dashboard/.
 *
 * @module music-dashboard.ui
 */

import { prefersReducedMotion } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { createLogger } from '../utils/logger.js';
import { createEmptyState } from './components/empty-state.js';
import {
  animateDashboardSections,
  bindFeatureEvents,
  bindMusicSourceEvents,
  connectAppleMusicAccount,
  createDashboardPanelDom,
  fetchDashboardData,
} from './music-dashboard/actions.js';
import {
  renderCoachingMessage,
  renderEmptyView,
  renderErrorView,
  renderGrowthAreas,
  renderHeader,
  renderJourneyStats,
  renderLoadingView,
  renderPersonality,
  renderStrengths,
} from './music-dashboard/render-core.js';
import {
  renderDailyChallengeView,
  renderMusicSourcesCompactView,
  renderMusicSourcesView,
  renderShareableCards,
  renderSocialStats,
  renderTimeMachine,
} from './music-dashboard/render-features.js';
import {
  renderMemorableMoments,
  renderMilestones,
  renderPersonaStats,
} from './music-dashboard/render-highlights.js';
import { getMusicBaseStyles } from './music-dashboard/styles-base.js';
import { getMusicChallengeStyles } from './music-dashboard/styles-challenges.js';
import { getMusicInsightsStyles } from './music-dashboard/styles-insights.js';
import { getMusicSocialStyles } from './music-dashboard/styles-social.js';
import { getMusicSourcesStyles } from './music-dashboard/styles-sources.js';
import type {
  MusicDashboardCssTokens,
  MusicDashboardUICallbacks,
  MusicInsights,
  MusicalYouProfile,
} from './music-dashboard/types.js';

// Re-export types for backward compatibility
export type { MusicDashboardUICallbacks } from './music-dashboard/types.js';

const log = createLogger('MusicDashboard');

const MUSIC_CSS_TOKENS: MusicDashboardCssTokens = {
  spinDuration: '1s',
};

// ============================================================================
// MUSIC DASHBOARD UI CLASS
// ============================================================================

class MusicDashboardUI {
  private panel: HTMLElement | null = null;
  private wrapper: HTMLElement | null = null;
  private callbacks: MusicDashboardUICallbacks = {};
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;
  private profileData: MusicalYouProfile | null = null;

  initialize(): void {
    if (this.panel) return;

    // HMR protection
    document.querySelectorAll('.music-dashboard').forEach((el) => el.remove());

    this.injectStyles();
    const { panel, wrapper } = createDashboardPanelDom(
      () => this.isVisible,
      () => this.hide()
    );
    this.panel = panel;
    this.wrapper = wrapper;
  }

  setCallbacks(callbacks: MusicDashboardUICallbacks): void {
    this.callbacks = callbacks;
  }

  async show(): Promise<void> {
    this.initialize();
    if (!this.panel || !this.wrapper) return;

    this.showLoading();

    try {
      const { insightsResult, profileData } = await fetchDashboardData();

      if (profileData !== undefined) {
        this.profileData = profileData;
      }

      if (insightsResult.success && insightsResult.insights) {
        this.renderContent(insightsResult.insights);

        if (!prefersReducedMotion()) {
          animateDashboardSections(this.wrapper);
        }
      } else {
        this.showError(t('musicDashboard.error.loadFailed'));
      }
    } catch (error) {
      log.error('Failed to fetch music insights', error);
      this.showError(t('musicDashboard.error.loadFailed'));
    }
  }

  showLoading(): void {
    this.initialize();
    if (!this.panel || !this.wrapper) return;

    this.wrapper.innerHTML = renderLoadingView();
    this.bindCloseButton();
    this.panel.classList.add('music-dashboard--visible');
    this.isVisible = true;
  }

  showError(message: string): void {
    if (!this.wrapper) return;

    this.wrapper.innerHTML = renderErrorView(message);
    this.bindCloseButton();
    this.wrapper.querySelector('.music-dashboard__cta')?.addEventListener('click', () => {
      this.hide();
      this.callbacks.onPlayGame?.('name-that-tune');
    });
  }

  hide(): void {
    if (!this.panel) return;

    this.panel.classList.remove('music-dashboard--visible');
    this.isVisible = false;
    this.callbacks.onClose?.();
  }

  isOpen(): boolean {
    return this.isVisible;
  }

  private bindCloseButton(): void {
    this.wrapper
      ?.querySelector('.music-dashboard__close')
      ?.addEventListener('click', () => void this.hide());
  }

  private renderContent(insights: MusicInsights): void {
    if (!this.wrapper) return;

    // Handle no data case
    if (!insights.hasData) {
      this.renderEmptyState(insights);
      return;
    }

    this.wrapper.innerHTML = `
      ${renderHeader()}

      <div class="music-dashboard__scroll">
        ${renderPersonality(insights.personality)}
        ${renderCoachingMessage(insights.coachingMessage)}
        ${this.renderMusicSources()}
        ${this.renderDailyChallenge()}
        ${renderJourneyStats(insights.journeyStats)}
        ${renderTimeMachine(this.profileData)}
        ${renderStrengths(insights.strengths)}
        ${renderGrowthAreas(insights.growthAreas)}
        ${renderSocialStats(this.profileData)}
        ${renderMilestones(insights.milestones, insights.nextMilestone)}
        ${renderMemorableMoments(insights.memorableMoments)}
        ${renderShareableCards()}
        ${renderPersonaStats(insights.personaStats)}
      </div>
    `;

    this.bindCloseButton();
    bindFeatureEvents(this.wrapper, {
      onHide: () => this.hide(),
      onConnectApple: () => void this.connectAppleMusic(),
      callbacks: this.callbacks,
    });
  }

  private renderEmptyState(insights: MusicInsights): void {
    if (!this.wrapper) return;

    const emptyStateEl = createEmptyState('music-dashboard');
    this.wrapper.innerHTML = renderEmptyView(
      this.renderMusicSourcesCompact(),
      insights.gamesNeededForFullInsights
    );

    const emptyContainer = this.wrapper.querySelector('#music-empty-state-container');
    if (emptyContainer) {
      emptyContainer.appendChild(emptyStateEl);
    }

    this.bindCloseButton();
    this.wrapper.querySelector('.music-dashboard__cta')?.addEventListener('click', () => {
      this.hide();
      this.callbacks.onPlayGame?.('name-that-tune');
    });
    bindMusicSourceEvents(this.wrapper, () => void this.connectAppleMusic());
  }

  private renderMusicSourcesCompact(): string {
    return renderMusicSourcesCompactView(this.profileData);
  }

  private renderMusicSources(): string {
    return renderMusicSourcesView(this.profileData);
  }

  private renderDailyChallenge(): string {
    return renderDailyChallengeView(this.profileData);
  }

  private async connectAppleMusic(): Promise<void> {
    await connectAppleMusicAccount(() => void this.show());
  }

  private injectStyles(): void {
    if (this.styleElement) return;

    this.styleElement = document.createElement('style');
    this.styleElement.textContent = [
      getMusicBaseStyles(),
      getMusicInsightsStyles(),
      getMusicChallengeStyles(),
      getMusicSocialStyles(),
      getMusicSourcesStyles(MUSIC_CSS_TOKENS),
    ].join('\n');

    document.head.appendChild(this.styleElement);
  }
}

// ============================================================================
// SINGLETON EXPORT
// ============================================================================

export const musicDashboard = new MusicDashboardUI();

/**
 * Show the music dashboard
 */
export function showMusicDashboard(): void {
  void musicDashboard.show();
}

/**
 * Initialize the music dashboard (call once at app startup)
 */
export function initMusicDashboardUI(): void {
  // Dashboard is lazy-initialized, nothing to do here
}
