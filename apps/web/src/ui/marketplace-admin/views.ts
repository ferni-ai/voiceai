/**
 * HTML view builders and formatting utilities for Marketplace Admin Review Queue UI.
 *
 * @module ui/marketplace-admin/views
 */

import { t } from '../../i18n/index.js';
import { ICONS } from './icons.js';
import type {
  AdminState,
  MarketplaceAdminCssTokens,
  PendingReview,
  QueueItem,
} from './types.js';

export function buildAdminShellHtml(state: AdminState): string {
  return `
    <div class="admin-backdrop"></div>
    <div class="admin-panel">
      <header class="admin-header">
        <button class="admin-close" aria-label="${t('accessibility.closeAdmin')}">
          ${ICONS.close}
        </button>
        <h1 class="admin-title">Marketplace Admin</h1>
        <p class="admin-subtitle">Review submissions and moderate content</p>
      </header>

      <nav class="admin-tabs" role="tablist">
        <button aria-label="Review Queue" role="tab" class="admin-tab admin-tab--active" data-tab="queue">
          ${ICONS.clock} Review Queue
          <span class="tab-badge">${state.queue.length}</span>
        </button>
        <button aria-label="Reviews" role="tab" class="admin-tab" data-tab="reviews">
          ${ICONS.star} Reviews
          <span class="tab-badge">${state.pendingReviews.length}</span>
        </button>
        <button aria-label="Stats" role="tab" class="admin-tab" data-tab="stats">
          ${ICONS.barChart} Stats
        </button>
      </nav>

      <main class="admin-content"></main>
    </div>
  `;
}

export function buildLoadErrorHtml(tokens: MarketplaceAdminCssTokens): string {
  return `
      <div class="admin-error" style="text-align: center; padding: var(--space-8, 32px); color: ${tokens.errorMutedColor};">
        Couldn't load data. <button type="button" style="color: var(--color-ferni-on-surface); background: none; border: none; cursor: pointer; text-decoration: underline;">Try again?</button>
      </div>
    `;
}

export function buildQueueHtml(queue: QueueItem[]): string {
  if (queue.length === 0) {
    return `
      <div class="admin-empty">
        <div class="empty-icon">${ICONS.check}</div>
        <h3>All caught up!</h3>
        <p>No items pending review</p>
      </div>
    `;
  }

  return `
    <div class="queue-list" role="list">
      ${queue.map((item) => renderQueueItem(item)).join('')}
    </div>
  `;
}

function renderQueueItem(item: QueueItem): string {
  const typeIcon = item.type === 'agent' ? ICONS.bot : ICONS.tool;
  const timeAgo = formatTimeAgo(item.submittedAt);

  return `
    <article class="queue-item" data-item-id="${item.id}">
      <div class="queue-item-header">
        <div class="item-icon ${item.type}">${typeIcon}</div>
        <div class="item-info">
          <h3 class="item-name">${item.displayName ?? item.name}</h3>
          <p class="item-meta">
            ${item.type} • v${item.version} • by ${item.publisher.name}
            ${item.publisher.verified ? '<span class="verified-badge">✓</span>' : ''}
          </p>
        </div>
        <div class="item-trust" data-trust="${item.trustLevel}">
          ${ICONS.shield}
          ${item.trustLevel}
        </div>
      </div>

      <p class="item-description">${item.description}</p>

      <div class="item-details">
        <span class="detail">
          <strong>${item.permissions.required}</strong> required permissions
        </span>
        <span class="detail">
          <strong>${item.permissions.optional}</strong> optional
        </span>
        <span class="detail">
          ${item.category}
        </span>
        <span class="detail time">
          ${timeAgo}
        </span>
      </div>

      <div class="item-tags">
        ${item.tags
          .slice(0, 5)
          .map((tag) => `<span class="tag">${tag}</span>`)
          .join('')}
      </div>

      <div class="item-actions" role="button" tabindex="0">
        <button aria-label="Reject" class="action-btn action-btn--reject" data-action="reject" data-item-id="${item.id}">
          ${ICONS.x} Reject
        </button>
        <button aria-label="Confirm" class="action-btn action-btn--approve" data-action="approve" data-item-id="${item.id}">
          ${ICONS.check} Approve
        </button>
      </div>
    </article>
  `;
}

export function buildReviewsHtml(pendingReviews: PendingReview[]): string {
  if (pendingReviews.length === 0) {
    return `
      <div class="admin-empty">
        <div class="empty-icon">${ICONS.check}</div>
        <h3>All reviews moderated!</h3>
        <p>No reviews pending moderation</p>
      </div>
    `;
  }

  return `
    <div class="reviews-list" role="list">
      ${pendingReviews.map((review) => renderReviewItem(review)).join('')}
    </div>
  `;
}

function renderReviewItem(review: PendingReview): string {
  const stars = '★'.repeat(review.rating) + '☆'.repeat(5 - review.rating);

  return `
    <article class="review-item" data-review-id="${review.id}">
      <div class="review-header">
        <span class="review-rating">${stars}</span>
        <span class="review-author">${review.userName ?? 'Anonymous'}</span>
        <span class="review-time">${formatTimeAgo(review.createdAt)}</span>
      </div>
      ${review.title ? `<h4 class="review-title">${review.title}</h4>` : ''}
      <p class="review-body">${review.body}</p>
      <div class="review-actions" role="button" tabindex="0">
        <button aria-label="Reject" class="action-btn action-btn--reject" data-action="reject-review" data-review-id="${review.id}">
          Reject
        </button>
        <button aria-label="Approve" class="action-btn action-btn--approve" data-action="approve-review" data-review-id="${review.id}">
          Approve
        </button>
      </div>
    </article>
  `;
}

export function buildStatsHtml(stats: AdminState['stats']): string {
  return `
    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-value">${stats.items.total}</div>
        <div class="stat-label">Total Items</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.items.verified}</div>
        <div class="stat-label">Verified</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.items.pending}</div>
        <div class="stat-label">Pending Review</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.pendingReviews}</div>
        <div class="stat-label">Pending Reviews</div>
      </div>
    </div>
  `;
}

export function bindItemActions(
  content: Element,
  approveAction: string,
  rejectAction: string,
  idKey: 'itemId' | 'reviewId',
  onApprove: (id: string) => void,
  onReject: (id: string) => void
): void {
  content.querySelectorAll(`[data-action="${approveAction}"]`).forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const id = (e.currentTarget as HTMLElement).dataset[idKey];
      if (id) onApprove(id);
    });
  });

  content.querySelectorAll(`[data-action="${rejectAction}"]`).forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const id = (e.currentTarget as HTMLElement).dataset[idKey];
      if (id) onReject(id);
    });
  });
}

function formatTimeAgo(isoString: string): string {
  const date = new Date(isoString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}
