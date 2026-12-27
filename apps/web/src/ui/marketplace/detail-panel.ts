/**
 * Marketplace Agent Detail Panel
 *
 * Slide-over detail sheet showing agent bio, tags, ratings, and reviews.
 *
 * @module marketplace/detail-panel
 */

import { DURATION } from '../../config/animation-constants.js';
import { formatDate, formatNumber, t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { marketplaceService, type MarketplaceAgent } from '../../services/marketplace.service.js';
import { apiGet } from '../../utils/api.js';
import { addTapListener, cleanupTapListeners } from '../../utils/ios-touch.js';
import { createLogger } from '../../utils/logger.js';
import { soundUI } from '../sound.ui.js';
import { getPersonaGradient } from './constants.js';
import { setupReviewFormListeners } from './detail-review-form.js';
import { categoryLabel, ONE_DECIMAL, trackedTimeout } from './runtime-state.js';
import { getDetailStyles } from './styles/index.js';
import { renderStars } from './utils.js';

const log = createLogger('Marketplace');

interface AgentReview {
  id: string;
  userId: string;
  userName?: string;
  rating: number;
  title?: string;
  body: string;
  createdAt: string;
  helpfulCount: number;
  publisherResponse?: {
    body: string;
    respondedAt: string;
  };
}

interface ReviewStats {
  totalReviews: number;
  averageRating: number;
  ratingDistribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

let detailPanel: HTMLElement | null = null;

async function fetchAgentReviews(agentId: string): Promise<AgentReview[]> {
  try {
    const response = await apiGet<{ reviews?: AgentReview[] }>(
      `/api/marketplace/reviews/${agentId}?limit=10&status=approved`
    );
    if (!response.ok || !response.data) return [];
    return response.data.reviews || [];
  } catch {
    return [];
  }
}

async function fetchAgentReviewStats(agentId: string): Promise<ReviewStats> {
  const defaultStats: ReviewStats = {
    totalReviews: 0,
    averageRating: 0,
    ratingDistribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  };
  try {
    const response = await apiGet<ReviewStats>(`/api/marketplace/reviews/${agentId}/stats`);
    if (!response.ok || !response.data) return defaultStats;
    return response.data;
  } catch {
    return defaultStats;
  }
}

function renderReviewCard(review: AgentReview): string {
  const date = formatDate(new Date(review.createdAt), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return `
    <article class="review-card">
      <header class="review-header">
        <div class="review-rating">${renderStars(review.rating)}</div>
        <span class="review-date">${date}</span>
      </header>
      ${review.title ? `<h4 class="review-title">${review.title}</h4>` : ''}
      <p class="review-body">${review.body}</p>
      ${
        review.helpfulCount > 0
          ? `
        <div class="review-helpful">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/>
          </svg>
          ${t('marketplace.helpfulCount', { count: review.helpfulCount })}
        </div>
      `
          : ''
      }
      ${
        review.publisherResponse
          ? `
        <div class="review-response">
          <p class="review-response-label">${t('marketplace.response.label')}</p>
          <p class="review-response-body">${review.publisherResponse.body}</p>
        </div>
      `
          : ''
      }
    </article>
  `;
}

function buildDetailPanelHtml(
  agent: MarketplaceAgent,
  reviews: AgentReview[],
  stats: ReviewStats,
  isInstalled: boolean
): string {
  const initials = agent.name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const gradient = getPersonaGradient(agent.id);

  return `
    <div class="detail-backdrop"></div>
    <div class="detail-panel">
      <button class="detail-close" aria-label="${t('accessibility.closeDetails')}">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>

      <header class="detail-header">
        <div class="detail-avatar" style="background: ${gradient};">${initials}</div>
        <div class="detail-meta">
          <h2 id="detail-title" class="detail-name">${agent.name}</h2>
          <p class="detail-category">${categoryLabel(agent.category)}</p>
          ${
            stats.totalReviews > 0
              ? `
            <div class="detail-rating">
              <span class="detail-stars">${renderStars(stats.averageRating)}</span>
              <span class="detail-rating-value">${formatNumber(stats.averageRating, ONE_DECIMAL)}</span>
              <span class="detail-rating-count">(${tp('marketplace.reviews.count', stats.totalReviews)})</span>
            </div>
          `
              : ''
          }
        </div>
      </header>

      <div class="detail-content">
        <section class="detail-section">
          <h3 class="detail-section-title">${t('marketplace.reviews.about')}</h3>
          <p class="detail-description">${agent.description || agent.short_description}</p>
          <p class="detail-author">${t('marketplace.detail.createdBy', { author: agent.author })}</p>
        </section>

        ${
          agent.tags.length > 0
            ? `
          <section class="detail-section">
            <h3 class="detail-section-title">${t('marketplace.reviews.specialties')}</h3>
            <div class="detail-tags">
              ${agent.tags.map((tag) => `<span class="detail-tag">${tag}</span>`).join('')}
            </div>
          </section>
        `
            : ''
        }

        <section class="detail-section">
          <h3 class="detail-section-title">${t('marketplace.reviews.reviews')}</h3>
          ${
            reviews.length > 0
              ? `<div class="detail-reviews">${reviews.map((review) => renderReviewCard(review)).join('')}</div>`
              : `<p class="detail-empty-reviews">${t('marketplace.reviews.noReviews')}</p>`
          }
        </section>

        <section class="detail-section review-form-section">
          <h3 class="detail-section-title">${t('marketplace.reviews.writeReview')}</h3>
          <form class="review-form" data-agent-id="${agent.id}">
            <div class="review-rating-select">
              <span class="review-rating-label">${t('marketplace.reviews.yourRating')}</span>
              <div class="star-selector" role="group" aria-label="${t('accessibility.selectRating')}">
                ${[1, 2, 3, 4, 5]
                  .map(
                    (n) => `
                  <button type="button" class="star-btn" data-rating="${n}" aria-label="${tp('marketplace.reviews.starsAria', n)}">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                    </svg>
                  </button>
                `
                  )
                  .join('')}
              </div>
              <input type="hidden" name="rating" value="0" required />
            </div>
            <div class="form-group">
              <input type="text" name="title" class="review-title-input" placeholder="${t('marketplace.reviews.titleOptional')}" maxlength="100" />
            </div>
            <div class="form-group">
              <textarea name="body" class="review-body-input" placeholder="${t('marketplace.reviews.shareExperience')}" rows="3" required minlength="10" maxlength="1000"></textarea>
              <span class="char-count">0/1000</span>
            </div>
            <button type="submit" class="review-submit-btn" disabled>
              ${t('marketplace.reviews.submit')}
            </button>
          </form>
        </section>
      </div>

      <footer class="detail-footer">
        <button class="detail-action ${isInstalled ? 'uninstall' : 'install'}" data-agent-id="${agent.id}">
          ${isInstalled ? t('marketplace.detail.removeFromTeam') : t('marketplace.detail.addToTeam')}
        </button>
      </footer>
    </div>
  `;
}

function closeDetailPanel(): void {
  if (!detailPanel) return;

  detailPanel.classList.remove('open');
  soundUI.play('switch');
  cleanupTapListeners(detailPanel);

  trackedTimeout(() => {
    detailPanel?.remove();
    detailPanel = null;
  }, DURATION.SLOW);
}

/** Show the detail view for an agent with reviews. */
export async function showAgentDetail(
  agentId: string,
  onAgentAction: (id: string, isUninstall: boolean) => Promise<void>
): Promise<void> {
  try {
    const registry = await marketplaceService.fetchRegistry();
    const agent = registry.agents.find((a) => a.id === agentId);
    if (!agent) {
      log.warn(`Agent not found: ${agentId}`);
      return;
    }

    const reviews = await fetchAgentReviews(agentId);
    const stats = await fetchAgentReviewStats(agentId);
    const isInstalled = marketplaceService.isAgentInstalled(agentId);

    if (detailPanel) detailPanel.remove();

    detailPanel = document.createElement('div');
    detailPanel.className = 'marketplace-detail';
    detailPanel.setAttribute('role', 'dialog');
    detailPanel.setAttribute('aria-labelledby', 'detail-title');
    detailPanel.innerHTML = buildDetailPanelHtml(agent, reviews, stats, isInstalled);

    if (!document.getElementById('marketplace-detail-styles')) {
      const styleSheet = document.createElement('style');
      styleSheet.id = 'marketplace-detail-styles';
      styleSheet.textContent = getDetailStyles();
      document.head.appendChild(styleSheet);
    }

    addTapListener(detailPanel.querySelector('.detail-backdrop'), closeDetailPanel);
    addTapListener(detailPanel.querySelector('.detail-close'), closeDetailPanel);

    const actionBtn = detailPanel.querySelector<HTMLElement>('.detail-action');
    addTapListener(actionBtn, () => {
      const id = actionBtn?.dataset.agentId;
      if (id && actionBtn) {
        closeDetailPanel();
        void onAgentAction(id, actionBtn.classList.contains('uninstall'));
      }
    });

    setupReviewFormListeners(detailPanel, agent.id);
    document.body.appendChild(detailPanel);

    requestAnimationFrame(() => {
      detailPanel?.classList.add('open');
    });

    soundUI.play('switch');
  } catch (err) {
    log.error('Failed to load agent details:', err);
  }
}
