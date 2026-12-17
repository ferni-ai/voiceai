/**
 * Dev Panel FTUE, Subscription Controls, Music Games & Music Player Status Sections
 */

import { ICONS } from '../icons.js';

export interface FtueMusicSectionsParams {
  ftueStatusHtml: string;
  subscriptionBypass: boolean;
  subscriptionEnabled: boolean;
  whitelistIds: string[];
}

function renderFtueAndSubscriptionSections(params: FtueMusicSectionsParams): string {
  const { ftueStatusHtml, subscriptionBypass, subscriptionEnabled, whitelistIds } = params;

  return `
      <!-- First-Time User Experience -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.user} First-Time User Experience</h3>
        <p class="dev-section__desc">Test progressive feature unlocking</p>

        <div class="dev-ftue-status" id="dev-ftue-status">${ftueStatusHtml}</div>

        <div class="dev-actions" role="button" tabindex="0">
          <button aria-label="Refresh" class="dev-action-btn dev-action-btn--warning" data-ftue="reset">${ICONS.refresh} Reset to First-Time User</button>
          <button aria-label="Simulate 1 Conversation" class="dev-action-btn" data-ftue="simulate-1">Simulate 1 Conversation</button>
          <button aria-label="Simulate 3 Conversations" class="dev-action-btn" data-ftue="simulate-3">Simulate 3 Conversations</button>
          <button aria-label="Simulate 5 Conversations" class="dev-action-btn" data-ftue="simulate-5">Simulate 5 Conversations</button>
          <button aria-label="Simulate 10 Conversations" class="dev-action-btn" data-ftue="simulate-10">Simulate 10 Conversations</button>
        </div>

        <div class="dev-ftue-legend">
          <h4>Feature Unlock Schedule</h4>
          <ul>
            <li><strong>0 convos:</strong> Just Ferni avatar</li>
            <li><strong>1+ convos:</strong> Greeting, streak badge, subscription badge</li>
            <li><strong>2+ convos:</strong> Onboarding tour, feature hints, persona intros</li>
            <li><strong>3+ convos:</strong> Stage celebrations, value capture</li>
            <li><strong>5+ convos:</strong> Trust signals</li>
          </ul>
        </div>
      </section>

      <!-- Subscription Controls -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.creditCard} Subscription Controls</h3>
        <p class="dev-section__desc">Admin controls for subscription gating</p>

        <div class="dev-toggle-row" role="button" tabindex="0">
          <label class="dev-toggle">
            <input type="checkbox" id="dev-subscription-bypass" ${subscriptionBypass ? 'checked' : ''}>
            <span class="dev-toggle__slider" role="button" tabindex="0"></span>
          </label>
          <span class="dev-toggle__label" role="button" tabindex="0">Bypass All Limits (Admin Mode)</span>
        </div>

        <div class="dev-toggle-row" role="button" tabindex="0">
          <label class="dev-toggle">
            <input type="checkbox" id="dev-subscription-enabled" ${subscriptionEnabled ? 'checked' : ''}>
            <span class="dev-toggle__slider" role="button" tabindex="0"></span>
          </label>
          <span class="dev-toggle__label" role="button" tabindex="0">Subscription Gating Enabled</span>
        </div>

        <div class="dev-input-row">
          <label class="dev-input__label">Whitelist User IDs (comma-separated)</label>
          <input type="text" id="dev-whitelist-ids" class="dev-input" placeholder="user123, user456" value="${whitelistIds.join(', ')}">
          <button aria-label="Confirm" class="dev-action-btn dev-action-btn--small" data-action="save-whitelist">${ICONS.check} Save</button>
        </div>

        <div class="dev-actions" role="button" tabindex="0">
          <button aria-label="Add" class="dev-action-btn" data-action="add-to-whitelist">${ICONS.userPlus} Whitelist Current User</button>
          <button aria-label="Remove" class="dev-action-btn" data-action="remove-from-whitelist">${ICONS.userMinus} Remove Current User</button>
          <button aria-label="Delete" class="dev-action-btn" data-action="clear-whitelist">${ICONS.trash} Clear Whitelist</button>
        </div>

        <div class="dev-status-row" id="dev-subscription-status">
          <span class="dev-status__label">Current Status:</span>
          <span class="dev-status__value" id="dev-sub-status-text">Loading...</span>
        </div>
      </section>
  `;
}

function renderMusicGameAndStatusSections(): string {
  return `
      <!-- Music Games -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.gamepad} Music Games</h3>
        <p class="dev-section__desc">Test music games and dashboard</p>
        <div class="dev-actions" role="button" tabindex="0">
          <button aria-label="Musical You Dashboard" class="dev-action-btn dev-action-btn--primary" data-game="dashboard">${ICONS.barChart} Musical You Dashboard</button>
          <button aria-label="Name That Tune" class="dev-action-btn" data-game="name-that-tune">${ICONS.music} Name That Tune</button>
          <button aria-label="One Word Song" class="dev-action-btn" data-game="one-word-song">${ICONS.messageCircle} One Word Song</button>
          <button aria-label="Desert Island Discs" class="dev-action-btn" data-game="desert-island">${ICONS.palmtree} Desert Island Discs</button>
          <button aria-label="This or That" class="dev-action-btn" data-game="this-or-that">${ICONS.zap} This or That</button>
          <button aria-label="Mood DJ Challenge" class="dev-action-btn" data-game="mood-dj">${ICONS.headphones} Mood DJ Challenge</button>
        </div>
      </section>

      <!-- Music Player Status -->
      <section class="dev-section" id="dev-music-status-section">
        <h3 class="dev-section__title">${ICONS.music} Music Player Status</h3>
        <p class="dev-section__desc">Real-time music player diagnostics</p>
        <div id="dev-music-status" class="dev-music-status">
          <div class="dev-music-status__loading">Loading music status...</div>
        </div>
        <div class="dev-actions" role="button" tabindex="0" style="margin-top: 8px;">
          <button aria-label="Refresh" class="dev-action-btn" data-music-action="refresh-status">${ICONS.refresh} Refresh Status</button>
          <button aria-label="Test iTunes API" class="dev-action-btn" data-music-action="test-itunes">${ICONS.music} Test iTunes API</button>
          <button aria-label="Confirm" class="dev-action-btn" data-music-action="test-spotify">${ICONS.headphones} Check Spotify</button>
        </div>
      </section>
  `;
}

export function renderFtueMusicSections(params: FtueMusicSectionsParams): string {
  return [renderFtueAndSubscriptionSections(params), renderMusicGameAndStatusSections()].join('\n');
}
