/**
 * Vibe Controller Base Styles (Overlay, Header, Presets, Sliders, Music)
 *
 * Uses design-system custom properties exclusively (zero hardcoded colors,
 * shadows, durations, easings, or font sizes).
 *
 * @module vibe-controller/styles-base
 */

const VIBE_BASE_STYLES = `
    .vibe-overlay {
      position: fixed;
      inset: 0;
      background: var(--color-utility-backdrop);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: var(--z-overlay);
      opacity: 0;
      visibility: hidden;
      transition: opacity var(--duration-slow) var(--ease-out-expo), visibility var(--duration-slow);
      padding: var(--spacing-md);
    }

    .vibe-overlay--visible {
      opacity: 1;
      visibility: visible;
    }

    .vibe-panel {
      background: var(--color-background-elevated);
      border-radius: var(--radius-2xl);
      max-width: 560px;
      width: 100%;
      max-height: calc(100vh - 64px);
      overflow: hidden;
      display: flex;
      flex-direction: column;
      box-shadow: var(--shadow-xl);
      transform: scale(0.95) translateY(20px);
      transition: transform var(--duration-slow) var(--ease-spring);
    }

    .vibe-overlay--visible .vibe-panel {
      transform: scale(1) translateY(0);
    }

    .vibe-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--spacing-lg);
      border-bottom: 1px solid var(--color-border-subtle);
    }

    .vibe-header__left {
      display: flex;
      flex-direction: column;
      gap: var(--spacing-2xs);
    }

    .vibe-header__title {
      font-size: var(--text-2xl);
      font-weight: var(--font-weight-bold);
      color: var(--color-text-primary);
      margin: 0;
      font-family: var(--font-display);
    }

    .vibe-close {
      width: 36px;
      height: 36px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: none;
      border: none;
      border-radius: var(--radius-full);
      color: var(--color-text-muted);
      cursor: pointer;
      transition: background var(--duration-fast), color var(--duration-fast);
    }

    .vibe-close:hover,
    .vibe-close:focus-visible {
      background: var(--color-background-secondary);
      color: var(--color-text-primary);
    }

    .vibe-close svg {
      width: 20px;
      height: 20px;
    }

    .vibe-body {
      flex: 1;
      overflow-y: auto;
      padding: var(--spacing-lg);
    }

    .vibe-presets {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: var(--space-3);
      margin-bottom: var(--space-8);
    }

    .vibe-preset {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--spacing-sm);
      padding: var(--spacing-md) var(--space-3);
      background: var(--color-background-secondary);
      border: 2px solid transparent;
      border-radius: var(--radius-lg);
      cursor: pointer;
      transition: all var(--duration-normal) var(--ease-standard);
    }

    .vibe-preset:hover {
      background: var(--color-background-tertiary);
      transform: translateY(-2px);
    }

    .vibe-preset:focus-visible {
      outline: 2px solid var(--color-ferni);
      outline-offset: 2px;
    }

    .vibe-preset--active {
      background: var(--color-ferni-tint);
      border-color: var(--color-ferni);
    }

    .vibe-preset__icon {
      width: 48px;
      height: 48px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--color-background-elevated);
      border-radius: var(--radius-full);
      color: var(--color-text-secondary);
      transition: all var(--duration-fast);
    }

    .vibe-preset--active .vibe-preset__icon {
      background: var(--color-ferni);
      color: var(--color-ferni-on-primary);
    }

    .vibe-preset__icon svg {
      width: 24px;
      height: 24px;
    }

    .vibe-preset__name {
      font-size: var(--text-base);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-primary);
    }

    .vibe-preset__desc {
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      text-align: center;
      line-height: 1.4;
    }

    .vibe-section {
      margin-bottom: var(--spacing-lg);
    }

    .vibe-section__header {
      display: flex;
      align-items: center;
      gap: var(--spacing-sm);
      margin-bottom: var(--spacing-md);
    }

    .vibe-section__icon {
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--color-ferni-tint);
      border-radius: var(--radius-sm);
      color: var(--persona-text);
    }

    .vibe-section__icon svg {
      width: 18px;
      height: 18px;
    }

    .vibe-section__title {
      font-size: var(--text-base);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-primary);
      margin: 0;
    }

    .vibe-section__status {
      margin-left: auto;
      font-size: var(--text-xs);
      color: var(--color-text-muted);
    }

    .vibe-section__status--connected {
      color: var(--color-semantic-success);
    }

    .vibe-control {
      display: flex;
      align-items: center;
      gap: var(--spacing-md);
      padding: var(--spacing-md);
      background: var(--color-background-secondary);
      border-radius: var(--radius-md);
    }

    .vibe-control__label {
      font-size: var(--text-sm);
      font-weight: var(--font-weight-medium);
      color: var(--color-text-secondary);
      min-width: 80px;
    }

    .vibe-control__slider {
      flex: 1;
      height: 6px;
      background: var(--color-background-tertiary);
      border-radius: var(--radius-full);
      appearance: none;
      cursor: pointer;
    }

    .vibe-control__slider::-webkit-slider-thumb {
      appearance: none;
      width: 20px;
      height: 20px;
      background: var(--color-ferni);
      border-radius: var(--radius-full);
      cursor: pointer;
      transition: transform var(--duration-fast);
    }

    .vibe-control__slider::-webkit-slider-thumb:hover {
      transform: scale(1.15);
    }

    .vibe-control__value {
      font-size: var(--text-sm);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-primary);
      min-width: 50px;
      text-align: right;
    }

    .vibe-music { display: flex; flex-direction: column; gap: var(--space-3); }
    .vibe-music__now-playing { display: flex; align-items: center; gap: var(--spacing-md); padding: var(--spacing-md); background: var(--color-background-secondary); border-radius: var(--radius-md); }
    .vibe-music__cover { width: 56px; height: 56px; background: var(--color-ferni-tint); border-radius: var(--radius-sm); display: flex; align-items: center; justify-content: center; color: var(--persona-text); }
    .vibe-music__cover svg { width: 28px; height: 28px; }
    .vibe-music__info { flex: 1; min-width: 0; }
    .vibe-music__track { font-size: var(--text-base); font-weight: var(--font-weight-medium); color: var(--color-text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .vibe-music__artist { font-size: var(--text-sm); color: var(--color-text-muted); }
    .vibe-music__controls { display: flex; align-items: center; gap: var(--spacing-sm); }
`;

export function getVibeBaseStyles(): string {
  return VIBE_BASE_STYLES;
}
