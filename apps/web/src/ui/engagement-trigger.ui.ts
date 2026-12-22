/**
 * Engagement Trigger Button UI
 *
 * Adds the two subtle Home screen quick-door buttons near the controls:
 * - #engagementTriggerBtn opens "Your Day" (Ferni Hub: open threads, promises,
 *   reminders, and background results).
 * - #insightsTriggerBtn opens "What Ferni Knows" (memory view / remembered facts).
 *
 * Brand-aligned: minimalist, unobtrusive, zen aesthetic.
 */

import { t } from '../i18n/index.js';
import { DURATION, EASING, prefersReducedMotion } from '../config/animation-constants.js';
import { isNoStreaksOn } from '../config/no-streaks.js';
import { isMenuActionVisible, isPanelVisible } from '../config/menu-visibility.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';

const log = createLogger('EngageTrigger');

// FIX BUG: Track all setTimeout calls for proper cleanup
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

// ============================================================================
// TYPES
// ============================================================================

export interface EngagementTriggerCallbacks {
  onEngagementClick?: () => void;
  onPredictionsClick?: () => void;
  onInsightsClick?: () => void;
}

export interface EngagementBadgeState {
  ritualsdue: number;
  predictionsReady: number;
  streakAtRisk: boolean;
  insightsNew: number;
}

/** "YYYY-MM-DD:count": how many due rituals the person had seen today when they last opened the panel */
export const RITUALS_SEEN_KEY = 'ferni:rituals-badge-seen';

function todayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

/** Due rituals already seen today (0 on a new day or when nothing is stored). */
function seenRitualsToday(): number {
  try {
    const [day, count] = (localStorage.getItem(RITUALS_SEEN_KEY) ?? '').split(':');
    return day === todayKey() ? Number(count) || 0 : 0;
  } catch {
    return 0; // storage blocked: show the badge as before
  }
}

// ============================================================================
// ENGAGEMENT TRIGGER UI
// ============================================================================

class EngagementTriggerUI {
  private container: HTMLElement | null = null;
  private callbacks: EngagementTriggerCallbacks = {};
  private badgeState: EngagementBadgeState = {
    ritualsdue: 0,
    predictionsReady: 0,
    streakAtRisk: false,
    insightsNew: 0,
  };
  private isInitialized = false;

  /**
   * Initialize the trigger button
   */
  initialize(callbacks: EngagementTriggerCallbacks): void {
    if (this.isInitialized && this.container) return;

    // Clean up any orphaned elements from HMR
    document.querySelectorAll('.engagement-triggers').forEach(el => el.remove());

    this.callbacks = callbacks;
    this.createStyles();
    this.createTriggerButton();
    this.isInitialized = true;
  }

  /**
   * Create the trigger button container
   */
  private createTriggerButton(): void {
    // Find the controls row to insert next to it
    const controlsRow = document.querySelector('.controls-row');
    if (!controlsRow) {
      log.warn('[EngagementTrigger] Controls row not found');
      return;
    }

    // Create container for engagement buttons
    this.container = document.createElement('div');
    this.container.className = 'engagement-triggers';
    this.container.innerHTML = `
      <button class="engagement-trigger-btn" id="engagementTriggerBtn" aria-label="${t('accessibility.openYourDay')}" title="${t('ui.yourDay')}">
        <svg class="engagement-trigger-btn__icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 2v4"/><path d="m4.93 10.93 1.41 1.41"/><path d="M2 18h2"/><path d="M20 18h2"/><path d="m19.07 10.93-1.41 1.41"/><path d="M22 22H2"/><path d="M16 18a4 4 0 0 0-8 0"/>
        </svg>
        <span class="engagement-trigger-btn__badge" id="engagementBadge"></span>
      </button>
      ${!isPanelVisible('predictions') ? '' : /* hidden: config/menu-visibility.ts */ `
      <button class="engagement-trigger-btn" id="predictionsTriggerBtn" aria-label="${t('accessibility.openPredictions')}" title="${t('titles.predictions')}">
        <svg class="engagement-trigger-btn__icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
        </svg>
        <span class="engagement-trigger-btn__badge" id="predictionsBadge"></span>
      </button>`}
      <button class="engagement-trigger-btn" id="insightsTriggerBtn" aria-label="${t('accessibility.openWhatFerniKnows')}" title="${t('ferniKnows.panelTitle')}">
        <svg class="engagement-trigger-btn__icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
        </svg>
        <span class="engagement-trigger-btn__badge" id="insightsBadge"></span>
      </button>
    `;

    // Insert after controls row (before spotify button if exists)
    controlsRow.parentNode?.insertBefore(this.container, controlsRow.nextSibling);

    // Bind click handlers
    const engagementBtn = document.getElementById('engagementTriggerBtn');
    const predictionsBtn = document.getElementById('predictionsTriggerBtn');
    const insightsBtn = document.getElementById('insightsTriggerBtn');

    engagementBtn?.addEventListener('click', () => {
      this.markRitualsSeen();
      this.callbacks.onEngagementClick?.();
      this.animateButtonPress(engagementBtn);
    });

    predictionsBtn?.addEventListener('click', () => {
      this.callbacks.onPredictionsClick?.();
      this.animateButtonPress(predictionsBtn);
    });

    insightsBtn?.addEventListener('click', () => {
      this.callbacks.onInsightsClick?.();
      this.animateButtonPress(insightsBtn);
    });
  }

  /**
   * Animate button press
   */
  private animateButtonPress(button: HTMLElement): void {
    if (prefersReducedMotion()) return;

    button.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(0.92)' },
        { transform: 'scale(1)' },
      ],
      {
        duration: DURATION.FAST,
        easing: EASING.SPRING_GENTLE,
      }
    );
  }

  /**
   * Update badge state
   */
  updateBadges(state: Partial<EngagementBadgeState>): void {
    this.badgeState = { ...this.badgeState, ...state };
    this.renderBadges();
  }

  /**
   * The person opened the panel: today's due rituals are seen, so the dot goes
   * until more come due. It used to stay on after every open (audit item 10).
   */
  private markRitualsSeen(): void {
    try {
      localStorage.setItem(RITUALS_SEEN_KEY, `${todayKey()}:${this.badgeState.ritualsdue}`);
    } catch (e) {
      log.debug('Could not remember the seen badge', e);
    }
    this.renderBadges();
  }

  /**
   * Render badge indicators
   */
  private renderBadges(): void {
    const engagementBadge = document.getElementById('engagementBadge');
    const predictionsBadge = document.getElementById('predictionsBadge');
    const insightsBadge = document.getElementById('insightsBadge');

    if (engagementBadge) {
      // #engagementTriggerBtn opens "What I'm Noticing" (Insights), not Rituals.
      // Never display a misleading rituals-due count badge on the Insights button while rituals are hidden.
      const count = isMenuActionVisible('ritual') ? this.badgeState.ritualsdue : 0;
      if (count > seenRitualsToday()) {
        engagementBadge.textContent = count.toString();
        engagementBadge.classList.add('engagement-trigger-btn__badge--visible');
        // "Streak at risk" urgency is streak guilt; never shown under VITE_NO_STREAKS.
        if (this.badgeState.streakAtRisk && !isNoStreaksOn()) {
          engagementBadge.classList.add('engagement-trigger-btn__badge--urgent');
        }
      } else {
        engagementBadge.textContent = '';
        engagementBadge.classList.remove('engagement-trigger-btn__badge--visible', 'engagement-trigger-btn__badge--urgent');
      }
    }

    if (predictionsBadge) {
      const count = this.badgeState.predictionsReady;
      if (count > 0) {
        predictionsBadge.textContent = count.toString();
        predictionsBadge.classList.add('engagement-trigger-btn__badge--visible');
      } else {
        predictionsBadge.classList.remove('engagement-trigger-btn__badge--visible');
      }
    }

    if (insightsBadge) {
      const count = this.badgeState.insightsNew;
      if (count > 0) {
        insightsBadge.textContent = count.toString();
        insightsBadge.classList.add('engagement-trigger-btn__badge--visible');
      } else {
        insightsBadge.classList.remove('engagement-trigger-btn__badge--visible');
      }
    }
  }

  /**
   * Show the triggers (for connected state)
   */
  show(): void {
    if (!this.container) return;
    this.container.classList.remove('engagement-triggers--hidden');
  }

  /**
   * Hide the triggers
   */
  hide(): void {
    if (!this.container) return;
    this.container.classList.add('engagement-triggers--hidden');
  }

  /**
   * Pulse the engagement button (for attention)
   */
  pulseEngagement(): void {
    const btn = document.getElementById('engagementTriggerBtn');
    if (!btn || prefersReducedMotion()) return;

    btn.classList.add('engagement-trigger-btn--pulse');
    trackedTimeout(() => btn.classList.remove('engagement-trigger-btn--pulse'), 2000);
  }

  /**
   * Create styles
   */
  private createStyles(): void {
    const styleId = 'engagement-trigger-styles';
    if (document.getElementById(styleId)) return;

    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      /* ========================================
         ENGAGEMENT TRIGGER BUTTONS
         Minimal, zen-inspired design
         ======================================== */

      .engagement-triggers {
        display: flex;
        align-items: center;
        gap: var(--ma-breath, 8px);
        opacity: 1;
        transform: translateY(0);
        pointer-events: auto;
        transition: opacity 300ms ease, transform 300ms ease;
        margin-top: var(--ma-breath, 8px);
        justify-content: center;
      }

      .engagement-triggers--hidden {
        opacity: 0;
        transform: translateY(8px);
        pointer-events: none;
      }

      .engagement-trigger-btn {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 44px;
        height: 44px;
        padding: 0;
        background: var(--color-background-elevated, #fffdfb);
        border: 1px solid var(--color-border-medium, rgba(44, 37, 32, 0.10));
        border-radius: var(--radius-full, 9999px);
        color: var(--color-text-secondary, #5c544a);
        cursor: pointer;
        transition: var(--transition-all-fast, all 150ms ease);
        box-shadow: var(--shadow-sm);
      }

      .engagement-trigger-btn:hover {
        background: var(--color-background-tertiary, #ebe6df);
        color: var(--color-text-primary, #2c2520);
        border-color: var(--color-border-strong, rgba(44, 37, 32, 0.18));
        transform: translateY(-2px);
        box-shadow: var(--shadow-md);
      }

      .engagement-trigger-btn:active {
        transform: scale(0.95);
      }

      .engagement-trigger-btn__icon {
        width: 20px;
        height: 20px;
        stroke-width: 2;
      }

      /* Badge */
      .engagement-trigger-btn__badge {
        position: absolute;
        top: -4px;
        right: -4px;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        font-size: 10px;
        font-weight: var(--font-weight-bold, 700);
        line-height: 16px;
        text-align: center;
        color: var(--color-text-on-accent);
        background: var(--color-accent-primary, #2d5a3d);
        border-radius: var(--radius-full, 9999px);
        opacity: 0;
        transform: scale(0);
        transition: opacity 200ms ease, transform 200ms var(--ease-ease-out-back, cubic-bezier(0.34, 1.56, 0.64, 1));
      }

      .engagement-trigger-btn__badge--visible {
        opacity: 1;
        transform: scale(1);
      }

      .engagement-trigger-btn__badge--urgent {
        background: var(--color-semantic-warning, #b8860b);
        animation: badgePulse 1.5s ease-in-out infinite;
      }

      @keyframes badgePulse {
        0%, 100% { transform: scale(1); }
        50% { transform: scale(1.1); }
      }

      /* Pulse animation for attention */
      .engagement-trigger-btn--pulse {
        animation: triggerPulse 2s ease-out;
      }

      @keyframes triggerPulse {
        0% { box-shadow: 0 0 0 0 var(--color-accent-glow, rgba(45, 90, 61, 0.3)); }
        70% { box-shadow: 0 0 0 12px transparent; }
        100% { box-shadow: 0 0 0 0 transparent; }
      }

      /* Connected state styling */
      .engagement-triggers--visible .engagement-trigger-btn {
        animation: triggerFadeIn 400ms var(--ease-ease-out-expo, cubic-bezier(0.16, 1, 0.3, 1)) forwards;
      }

      .engagement-triggers--visible .engagement-trigger-btn:nth-child(2) {
        animation-delay: 80ms;
      }

      .engagement-triggers--visible .engagement-trigger-btn:nth-child(3) {
        animation-delay: 160ms;
      }

      @keyframes triggerFadeIn {
        from {
          opacity: 0;
          transform: translateY(8px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      /* Dark theme (Cedar Night) */
      [data-theme="midnight"] .engagement-trigger-btn {
        background: var(--color-background-tertiary, #2a241f);
        border-color: var(--color-border-medium, rgba(215, 185, 145, 0.20));
        color: var(--color-text-secondary, #f0ebe4);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
      }

      [data-theme="midnight"] .engagement-trigger-btn:hover {
        background: var(--color-background-elevated, #352e28);
        color: var(--color-text-primary, #faf6f0);
        border-color: var(--color-border-strong, rgba(215, 185, 145, 0.30));
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
      }

      /* Reduced motion */
      @media (prefers-reduced-motion: reduce) {
        .engagement-triggers {
          transition: opacity 100ms ease;
          transform: none;
        }
        .engagement-trigger-btn--pulse,
        .engagement-trigger-btn__badge--urgent {
          animation: none;
        }
        .engagement-triggers--visible .engagement-trigger-btn {
          animation: none;
          opacity: 1;
        }
      }

      /* Mobile adjustments */
      @media (max-width: 480px) {
        .engagement-trigger-btn {
          width: 48px;
          height: 48px;
        }
        .engagement-trigger-btn__icon {
          width: 22px;
          height: 22px;
        }
      }
    `;

    document.head.appendChild(style);
  }

  /**
   * Cleanup
   */
  destroy(): void {
    if (this.container) {
      this.container.remove();
      this.container = null;
    }

    const style = document.getElementById('engagement-trigger-styles');
    if (style) {
      style.remove();
    }

    this.isInitialized = false;
  }
}

// ============================================================================
// SINGLETON EXPORT
// ============================================================================

export const engagementTriggerUI = new EngagementTriggerUI();

export function initEngagementTriggerUI(callbacks: EngagementTriggerCallbacks): void {
  engagementTriggerUI.initialize(callbacks);
}

