/**
 * Insights View Empty State Styles
 *
 * Verbatim CSS for the empty state hero, capabilities preview, and invitation.
 *
 * @module insights-view/styles-empty
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { InsightsCssTokens } from './types.js';

function part1(t: InsightsCssTokens): string {
  return `
      /* ========================================
         EMPTY STATE - "Better Than Human" Preview
         ======================================== */

      .insights-empty-state {
        padding: var(--space-2, 8px) 0;
      }

      /* Hero - The Promise */
      .insights-empty__hero {
        position: relative;
        text-align: center;
        padding: var(--space-6, 24px) var(--space-4, 16px);
        margin-bottom: var(--space-5, 20px);
      }

      .insights-empty__glow {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 180px;
        height: 180px;
        background: radial-gradient(
          circle,
          ${t.glowTint} 0%,
          transparent 70%
        );
        border-radius: var(--radius-full);
        pointer-events: none;
        animation: insightsGlowPulse ${t.glowDuration} ease-in-out infinite;
      }

      @keyframes insightsGlowPulse {
        0%, 100% { opacity: 0.6; transform: translate(-50%, -50%) scale(1); }
        50% { opacity: 1; transform: translate(-50%, -50%) scale(1.1); }
      }

      .insights-empty__icon-ring {
        position: relative;
        z-index: 1;
        width: 72px;
        height: 72px;
        margin: 0 auto var(--space-4, 16px);
        border-radius: var(--radius-full);
        background: linear-gradient(
          135deg,
          ${t.ringTint},
          ${t.bgSecondaryWarm}
        );
        display: flex;
        align-items: center;
        justify-content: center;
        animation: insightsIconFloat ${t.floatDuration} ease-in-out infinite;
      }

      @keyframes insightsIconFloat {
        0%, 100% { transform: translateY(0); }
        50% { transform: translateY(-6px); }
      }

      .insights-empty__icon-inner {
        width: 52px;
        height: 52px;
        border-radius: var(--radius-full);
        background: linear-gradient(
          135deg,
          ${t.personaPrimary},
          ${t.personaSecondary}
        );
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
        box-shadow: ${t.iconInnerShadow};
      }

      .insights-empty__icon-inner svg {
        width: 24px;
        height: 24px;
      }

      .insights-empty__title {
        font-family: var(--font-display);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-2, 8px) 0;
        line-height: 1.3;
      }

      .insights-empty__subtitle {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
        line-height: 1.5;
        margin: 0;
        max-width: 280px;
        margin-left: auto;
        margin-right: auto;
      }
`;
}

function part2(t: InsightsCssTokens): string {
  return `
      /* Capabilities Preview - The Superhuman Promise */
      .insights-empty__capabilities {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
        margin-bottom: var(--space-5, 20px);
      }

      .insights-empty__capability {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: ${t.bgSecondaryWarm};
        border-radius: var(--radius-lg, 1rem);
        border: 1px solid var(--color-border-subtle);
        opacity: 0;
        transform: translateY(8px);
        animation: insightsCapabilityEnter ${DURATION.MODERATE}ms ${EASING.SPRING} forwards;
        animation-delay: var(--delay, ${t.zeroDelay});
      }

      @keyframes insightsCapabilityEnter {
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      .insights-empty__cap-icon {
        width: 36px;
        height: 36px;
        border-radius: var(--radius-md, 0.5rem);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition: transform ${DURATION.FAST}ms ${EASING.SPRING};
      }

      .insights-empty__capability:hover .insights-empty__cap-icon {
        transform: scale(1.1);
      }

      .insights-empty__cap-icon svg {
        width: 18px;
        height: 18px;
      }

      .insights-empty__cap-icon--memory {
        background: linear-gradient(135deg, ${t.capMemoryA}, ${t.capMemoryB});
        color: var(--color-accent-text);
      }

      .insights-empty__cap-icon--pattern {
        background: linear-gradient(135deg, ${t.capPatternA}, ${t.capPatternB});
        color: ${t.personaPeter};
      }

      .insights-empty__cap-icon--growth {
        background: linear-gradient(135deg, ${t.capGrowthA}, ${t.capGrowthB});
        color: ${t.personaMaya};
      }

      .insights-empty__cap-icon--concern {
        background: linear-gradient(135deg, ${t.capConcernA}, ${t.capConcernB});
        color: ${t.personaJordan};
      }

      .insights-empty__cap-content {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }

      .insights-empty__cap-title {
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
      }

      .insights-empty__cap-desc {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
        line-height: 1.4;
        font-style: italic;
      }

      /* Warm Invitation */
      .insights-empty__invitation {
        text-align: center;
        padding: var(--space-4, 16px);
        background: ${t.bgSecondaryWarm};
        border-radius: var(--radius-xl, 1.25rem);
        border: 1px solid var(--color-border-subtle);
      }

      .insights-empty__invitation-text {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
        line-height: 1.5;
        margin: 0 0 var(--space-3, 12px) 0;
        font-style: italic;
      }

      .insights-empty__invitation-footer {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-accent-text);
      }

      .insights-empty__invitation-icon {
        font-size: var(--text-base, 1rem);
      }
`;
}

export function getInsightsEmptyStyles(t: InsightsCssTokens): string {
  return part1(t) + part2(t);
}
