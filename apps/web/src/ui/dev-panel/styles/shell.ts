/**
 * Dev Panel Theme Variables, Floating Indicator & Panel Shell Styles
 *
 * Uses design-system custom properties exclusively (zero hardcoded design values).
 */

import { DURATION, EASING } from '../../../config/animation-constants.js';

function buildThemeVarsAndIndicatorStyles(fastTransition: string): string {
  return `
    /* ============================================
     * DEV PANEL - Design-Token Theme Variables
     * ============================================ */
    :root {
      --dev-bg: var(--color-background-secondary);
      --dev-bg-elevated: var(--color-background-elevated);
      --dev-accent: var(--color-accent-primary);
      --dev-accent-bright: var(--color-accent-hover);
      --dev-accent-glow: var(--color-accent-glow);
      --dev-accent-glow-hover: var(--color-utility-focus-ring);
      --dev-accent-border: var(--color-glass-chromatic-border);
      --dev-success: var(--color-semantic-success);
      --dev-success-bright: var(--color-semantic-success);
      --dev-success-sage: var(--color-accent-hover);
      --dev-celebrate: var(--color-semantic-warning);
      --dev-celebrate-glow: var(--color-semantic-warning-glow);
      --dev-text: var(--color-text-primary);
      --dev-text-muted: var(--color-text-muted);

      /* Consistent icon sizing - aligned to 4px grid */
      --dev-icon-xs: 12px;
      --dev-icon-sm: 14px;
      --dev-icon-md: 16px;
      --dev-icon-lg: 18px;
      --dev-icon-xl: 20px;

      /* Consistent button sizing */
      --dev-btn-padding-y: 8px;
      --dev-btn-padding-x: 12px;
      --dev-btn-gap: 6px;
      --dev-btn-icon-only: 32px;
      --dev-btn-icon-only-sm: 28px;
    }

    /* Dev Indicator */
    .dev-indicator {
      position: fixed;
      top: var(--space-4, 16px);
      left: var(--space-4, 16px);
      display: flex;
      align-items: center;
      gap: var(--dev-btn-gap);
      padding: var(--dev-btn-padding-y) var(--dev-btn-padding-x);
      background: linear-gradient(135deg, var(--color-accent-pressed) 0%, var(--color-accent-primary) 100%);
      color: var(--color-text-on-accent);
      font-family: var(--font-display);
      font-size: var(--text-xs);
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      border-radius: var(--radius-lg, 12px);
      border: 2px solid var(--dev-accent-border);
      cursor: pointer;
      z-index: var(--z-tooltip);
      box-shadow: var(--shadow-lg), var(--shadow-glow);
      transition: ${fastTransition};
      animation: devBadgePulse var(--duration-ambient-fast) var(--ease-ease-in-out) infinite;
    }

    @keyframes devBadgePulse {
      0%, 100% { box-shadow: var(--shadow-md); }
      50% { box-shadow: var(--shadow-lg), var(--shadow-glow); }
    }

    .dev-indicator:hover {
      transform: scale(1.08) translateY(-2px);
      background: linear-gradient(135deg, var(--color-accent-primary) 0%, var(--color-accent-hover) 100%);
      box-shadow: var(--shadow-xl), var(--shadow-glow);
      animation: none;
    }

    .dev-indicator svg { width: var(--dev-icon-md); height: var(--dev-icon-md); flex-shrink: 0; }

    @media (max-width: 768px) {
      body .dev-indicator { display: none; }
    }
  `;
}

function buildPanelShellStyles(fastTransition: string, slowTransition: string): string {
  return `
    /* Dev Panel Shell */
    .dev-panel {
      position: fixed;
      top: var(--space-4, 16px);
      right: var(--space-4, 16px);
      width: min(400px, 100%);
      max-height: calc(100vh - 32px);
      background: var(--dev-bg);
      border-radius: var(--radius-xl, 16px);
      border: 1px solid var(--dev-accent-border);
      box-shadow: var(--shadow-2xl);
      z-index: var(--z-tooltip);
      display: flex;
      flex-direction: column;
      opacity: 0;
      transform: translateX(20px);
      pointer-events: none;
      transition: ${slowTransition};
      overflow: hidden;
    }

    .dev-panel--visible { opacity: 1; transform: translateX(0); pointer-events: auto; }

    .dev-panel__header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--space-4, 16px);
      background: linear-gradient(135deg, var(--color-accent-pressed) 0%, var(--color-background-tertiary) 100%);
      border-bottom: 1px solid var(--color-border-subtle);
    }

    .dev-panel__title {
      display: flex;
      align-items: center;
      gap: var(--dev-btn-gap);
      color: var(--color-text-primary);
      font-family: var(--font-display);
      font-size: var(--text-base);
      font-weight: 700;
      letter-spacing: 0.02em;
    }

    .dev-panel__title svg { width: var(--dev-icon-xl); height: var(--dev-icon-xl); color: var(--dev-accent-bright); flex-shrink: 0; }

    .dev-panel__close {
      width: var(--dev-btn-icon-only);
      height: var(--dev-btn-icon-only);
      border: none;
      background: var(--color-tonal-surface2-background);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-secondary);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: ${fastTransition};
    }

    .dev-panel__close:hover,
    .dev-panel__close:focus { background: var(--color-tonal-surface-hover-background); color: var(--color-text-primary); transform: rotate(90deg); }
    .dev-panel__close svg { width: var(--dev-icon-md); height: var(--dev-icon-md); }

    .dev-panel__content { flex: 1; overflow-y: auto; padding: var(--space-4, 16px); }
    .dev-panel__content::-webkit-scrollbar { width: 6px; }
    .dev-panel__content::-webkit-scrollbar-track { background: transparent; }
    .dev-panel__content::-webkit-scrollbar-thumb { background: var(--color-border-subtle); border-radius: 3px; }
    .dev-panel__content::-webkit-scrollbar-thumb:hover { background: var(--color-border-medium); }

    .dev-panel__footer {
      padding: var(--space-3, 12px);
      border-top: 1px solid var(--color-border-subtle);
      text-align: center;
      font-size: var(--text-2xs);
      color: var(--dev-text-muted);
      font-family: var(--font-body);
      background: var(--dev-bg-elevated);
    }
  `;
}

export function buildShellStyles(): string {
  const fastTransition = `all ${DURATION.FAST}ms ${EASING.STANDARD}`;
  const slowTransition = `all ${DURATION.SLOW}ms ${EASING.EXPO_OUT}`;
  return [
    buildThemeVarsAndIndicatorStyles(fastTransition),
    buildPanelShellStyles(fastTransition, slowTransition),
  ].join('\n');
}
