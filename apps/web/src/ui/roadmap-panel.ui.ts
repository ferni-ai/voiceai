/**
 * Roadmap Panel UI
 *
 * A modal showcasing features that are growing (Seeds -> Sprouts -> Buds -> Blooms).
 * Delegates rendering, interactions, and styling to focused modules under `./roadmap-panel/`.
 */

import { DURATION } from '../config/animation-constants.js';
import { roadmapService, type RoadmapFeature } from '../services/roadmap.service.js';
import {
  bindDetailEvents,
  bindOverviewEvents,
  bindSuggestionEvents,
  bindSuggestionSuccessEvents,
} from './roadmap-panel/interactions.js';
import { renderFeatureDetailHtml } from './roadmap-panel/render-detail.js';
import { renderLoadingHtml, renderOverviewHtml } from './roadmap-panel/render-overview.js';
import {
  renderSuggestionModalHtml,
  renderSuggestionSuccessHtml,
} from './roadmap-panel/render-suggestion.js';
import { getRoadmapPanelStyles } from './roadmap-panel/styles.js';
import type { RoadmapEventHandlers } from './roadmap-panel/types.js';

class RoadmapPanelUI {
  private modal: HTMLElement | null = null;
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;

  private get handlers(): RoadmapEventHandlers {
    return {
      onHide: () => this.hide(),
      onShowOverview: () => this.renderOverview(),
      onShowFeatureDetail: (feature) => this.renderFeatureDetail(feature),
      onShowSuggestion: () => this.renderSuggestionModal(),
      onShowSuggestionSuccess: () => this.renderSuggestionSuccess(),
    };
  }

  /**
   * Show the roadmap panel, optionally highlighting a specific feature.
   */
  async show(featureId?: string): Promise<void> {
    this.cleanup();
    this.injectStyles();
    this.createModal();
    this.renderLoading();

    await Promise.all([
      roadmapService.fetchStats(),
      roadmapService.fetchSeedBalance(),
      roadmapService.fetchUserVotes(),
    ]).catch(() => {
      // Continue with cached data on error
    });

    const feature = featureId ? roadmapService.getFeature(featureId) : undefined;
    if (feature) {
      this.renderFeatureDetail(feature);
    } else {
      this.renderOverview();
    }

    requestAnimationFrame(() => {
      this.modal?.classList.add('roadmap-panel--visible');
      this.isVisible = true;
    });
  }

  /**
   * Hide the roadmap panel.
   */
  hide(): void {
    if (!this.modal) return;

    this.modal.classList.remove('roadmap-panel--visible');
    this.isVisible = false;

    setTimeout(() => {
      this.modal?.remove();
      this.modal = null;
    }, DURATION.MODERATE);
  }

  /**
   * Toggle visibility.
   */
  toggle(featureId?: string): void {
    if (this.isVisible) {
      this.hide();
    } else {
      void this.show(featureId);
    }
  }

  /**
   * Destroy and cleanup.
   */
  destroy(): void {
    document.removeEventListener('keydown', this.handleKeyDown);
    this.modal?.remove();
    this.styleElement?.remove();
    this.modal = null;
    this.styleElement = null;
    this.isVisible = false;
  }

  private cleanup(): void {
    document.querySelectorAll('.roadmap-panel').forEach((el) => el.remove());
  }

  private createModal(): void {
    this.modal = document.createElement('div');
    this.modal.className = 'roadmap-panel';
    this.modal.setAttribute('role', 'dialog');
    this.modal.setAttribute('aria-modal', 'true');
    this.modal.setAttribute('aria-labelledby', 'roadmap-title');

    document.addEventListener('keydown', this.handleKeyDown);
    document.body.appendChild(this.modal);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.isVisible) {
      this.hide();
    }
  };

  private renderLoading(): void {
    if (!this.modal) return;
    this.modal.innerHTML = renderLoadingHtml();
  }

  private renderOverview(): void {
    if (!this.modal) return;
    this.modal.innerHTML = renderOverviewHtml();
    bindOverviewEvents(this.modal, this.handlers);
  }

  private renderFeatureDetail(feature: RoadmapFeature): void {
    if (!this.modal) return;
    this.modal.innerHTML = renderFeatureDetailHtml(feature);
    bindDetailEvents(this.modal, feature, this.handlers);
  }

  private renderSuggestionModal(): void {
    if (!this.modal) return;
    this.modal.innerHTML = renderSuggestionModalHtml();
    bindSuggestionEvents(this.modal, this.handlers);
  }

  private renderSuggestionSuccess(): void {
    if (!this.modal) return;
    const body = this.modal.querySelector('.roadmap-panel__body');
    if (body) {
      body.innerHTML = renderSuggestionSuccessHtml();
      bindSuggestionSuccessEvents(this.modal, this.handlers);
    }
  }

  private injectStyles(): void {
    if (this.styleElement || document.getElementById('roadmap-panel-styles')) return;

    this.styleElement = document.createElement('style');
    this.styleElement.id = 'roadmap-panel-styles';
    this.styleElement.textContent = getRoadmapPanelStyles();
    document.head.appendChild(this.styleElement);
  }
}

// ============================================================================
// SINGLETON EXPORT
// ============================================================================

let instance: RoadmapPanelUI | null = null;

export function getRoadmapPanelUI(): RoadmapPanelUI {
  instance ??= new RoadmapPanelUI();
  return instance;
}

export function showRoadmapPanel(featureId?: string): void {
  void getRoadmapPanelUI().show(featureId);
}

export function hideRoadmapPanel(): void {
  getRoadmapPanelUI().hide();
}

export default RoadmapPanelUI;
