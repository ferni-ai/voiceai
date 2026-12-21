/**
 * Digital Twin Modal Shell, Onboarding & Hero Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/digital-twin/styles-core
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { DigitalTwinCssTokens } from './types.js';

function part1(t: DigitalTwinCssTokens): string {
  return `
  .digital-twin-modal {
    position: fixed;
    inset: 0;
    z-index: var(--z-tooltip);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    pointer-events: none;
    transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD};
  }

  .digital-twin-modal.open {
    opacity: 1;
    pointer-events: auto;
  }

  .digital-twin-modal__backdrop {
    position: absolute;
    inset: 0;
    background: ${t.cBackdrop};
  }

  .digital-twin-modal__container {
    position: relative;
    width: min(90vw, 640px);
    max-height: 90vh;
    background: var(--color-bg-elevated, ${t.cBgElevatedUpper});
    border: 1px solid var(--color-border-subtle, ${t.cWarm08});
    border-radius: var(--radius-xl, 20px);
    box-shadow: ${t.shContainer};
    display: flex;
    flex-direction: column;
    overflow: hidden;
    transform: scale(0.95) translateY(10px);
    transition: transform ${DURATION.SLOW}ms ${EASING.SPRING};
  }

  .digital-twin-modal.open .digital-twin-modal__container {
    transform: scale(1) translateY(0);
  }

  /* Header */
  .digital-twin-modal__header {
    padding: var(--space-6, 24px) var(--space-6, 24px) var(--space-4, 16px);
    border-bottom: 1px solid var(--color-border-subtle, ${t.cWarm08});
    text-align: center;
    position: relative;
  }

  .digital-twin-modal__close {
    position: absolute;
    top: var(--space-4, 16px);
    right: var(--space-4, 16px);
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    color: var(--color-text-muted, ${t.cTextMuted});
    border-radius: var(--radius-full, 9999px);
    cursor: pointer;
    transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
  }

  .digital-twin-modal__close:hover {
    background: var(--color-tonal-surface-hover-background);
    color: var(--color-text-primary, ${t.cTextPrimary});
  }

  .digital-twin-modal__close svg {
    width: 20px;
    height: 20px;
  }

  .digital-twin-modal__eyebrow {
    font-size: ${t.fs11};
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--color-accent, ${t.cAccent});
    margin-bottom: var(--space-2, 8px);
  }

  .digital-twin-modal__title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: clamp(24px, 4vw, 28px);
    font-weight: 600;
    color: var(--color-text-primary, ${t.cTextPrimary});
    line-height: 1.2;
    margin: 0;
  }

  .digital-twin-modal__subtitle {
    font-size: ${t.fs15};
    color: var(--color-text-secondary, ${t.cTextSecondary});
    margin-top: var(--space-2, 8px);
    line-height: 1.5;
  }

  /* Content */
  .digital-twin-modal__content {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-4, 16px) var(--space-6, 24px) var(--space-6, 24px);
  }

  /* Onboarding state - no twins yet */`;
}

function part2(t: DigitalTwinCssTokens): string {
  return `  .digital-twin-onboarding {
    text-align: center;
    padding: var(--space-2, 8px) 0 var(--space-6, 24px);
  }

  /* Hero illustration - premium "Better than Human" quality */
  .digital-twin-hero {
    width: 100%;
    max-width: 420px;
    margin: 0 auto var(--space-5, 20px);
    border-radius: var(--radius-2xl, 24px);
    overflow: hidden;
    background: linear-gradient(145deg, ${t.cHeroBg0} 0%, ${t.cHeroBg2} 100%);
    box-shadow: ${t.shHero};
    border: 1px solid ${t.cFerni08};
    transition: transform ${t.d04} ${t.eSpring},
                box-shadow ${t.d04} ease;
  }

  .digital-twin-hero:hover {
    transform: translateY(-2px);
    box-shadow: ${t.shHeroHover};
  }

  .digital-twin-hero svg {
    width: 100%;
    height: auto;
    display: block;
  }

  /* Respect reduced motion */
  @media (prefers-reduced-motion: reduce) {
    .digital-twin-hero {
      transition: none;
    }
    .digital-twin-hero:hover {
      transform: none;
    }
    .digital-twin-hero svg * {
      animation: none ${t.imp};
    }
  }

  /* Legacy icon style kept for fallback */
  .digital-twin-onboarding__icon {
    width: 80px;
    height: 80px;
    margin: 0 auto var(--space-6, 24px);
    background: linear-gradient(135deg, var(--color-accent, ${t.cAccent}), var(--color-ferni, ${t.cFerni}));
    border-radius: var(--radius-2xl, 24px);
    display: flex;
    align-items: center;
    justify-content: center;
    color: white;
  }

  .digital-twin-onboarding__icon svg {
    width: 40px;
    height: 40px;
  }

  .digital-twin-onboarding__heading {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs20};
    font-weight: 600;
    color: var(--color-text-primary, ${t.cTextPrimary});
    margin: 0 0 var(--space-3, 12px);
  }

  .digital-twin-onboarding__description {
    font-size: ${t.fs15};
    color: var(--color-text-secondary, ${t.cTextSecondary});
    line-height: 1.6;
    max-width: min(400px, 100%);
    margin: 0 auto var(--space-6, 24px);
  }

  /* Feature list */
  .digital-twin-features {
    display: grid;
    gap: var(--space-3, 12px);
    text-align: left;
    margin: var(--space-6, 24px) 0;
  }

  .digital-twin-feature {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3, 12px);
    padding: var(--space-4, 16px);
    background: var(--color-tonal-surface1-background);
    border-radius: var(--radius-lg, 12px);
  }

  .digital-twin-feature__icon {
    flex-shrink: 0;
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-accent-subtle, ${t.cAccent10});
    color: var(--color-accent, ${t.cAccent});
    border-radius: var(--radius-md, 8px);`;
}

export function getDigitalTwinCoreStyles(t: DigitalTwinCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
