/**
 * Vibe Controller Control, Setup & Activity Grid Styles
 *
 * @module vibe-controller/styles-controls
 */

const VIBE_CONTROLS_STYLES = `
    .vibe-music__btn {
      width: 40px;
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--color-ferni);
      border: none;
      border-radius: var(--radius-full);
      color: var(--color-ferni-on-primary);
      cursor: pointer;
      transition: all var(--duration-fast);
    }

    .vibe-music__btn:hover {
      background: var(--color-ferni-light);
      transform: scale(1.05);
    }

    .vibe-music__btn--secondary {
      background: var(--color-tonal-surface2-background);
      color: var(--color-text-secondary);
    }

    .vibe-music__btn--secondary:hover {
      background: var(--color-tonal-surface3-background);
      color: var(--color-text-primary);
    }

    .vibe-music__btn--secondary:active {
      background: var(--color-tonal-surface-active-background);
    }

    .vibe-music__btn svg {
      width: 18px;
      height: 18px;
    }

    .vibe-temp {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--spacing-lg);
      padding: var(--spacing-lg);
      background: var(--color-background-secondary);
      border-radius: var(--radius-lg);
    }

    .vibe-temp__btn {
      width: 48px;
      height: 48px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--color-background-elevated);
      border: 1px solid var(--color-border-medium);
      border-radius: var(--radius-full);
      color: var(--color-text-secondary);
      cursor: pointer;
      font-size: var(--text-2xl);
      font-weight: var(--font-weight-medium);
      transition: all var(--duration-fast);
    }

    .vibe-temp__btn:hover {
      background: var(--color-ferni);
      border-color: var(--color-ferni);
      color: var(--color-ferni-on-primary);
    }

    .vibe-temp__display {
      text-align: center;
    }

    .vibe-temp__value {
      font-size: var(--text-5xl);
      font-weight: var(--font-weight-light);
      color: var(--color-text-primary);
      line-height: 1;
    }

    .vibe-temp__label {
      font-size: var(--text-sm);
      color: var(--color-text-muted);
      margin-top: var(--spacing-xs);
    }

    .vibe-not-connected {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: var(--spacing-lg);
      background: var(--color-background-secondary);
      border-radius: var(--radius-md);
    }

    .vibe-not-connected__icon {
      width: 48px;
      height: 48px;
      margin-bottom: var(--space-3);
      color: var(--color-text-dimmed);
    }

    .vibe-not-connected__icon svg {
      width: 100%;
      height: 100%;
    }

    .vibe-not-connected__text {
      font-size: var(--text-sm);
      color: var(--color-text-muted);
      margin-bottom: var(--spacing-md);
    }

    .vibe-not-connected__btn {
      padding: var(--space-2_5) var(--space-5);
      background: var(--color-ferni);
      border: none;
      border-radius: var(--radius-full);
      color: var(--color-ferni-on-primary);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-medium);
      cursor: pointer;
      transition: all var(--duration-fast);
    }

    .vibe-not-connected__btn:hover {
      background: var(--color-ferni-light);
      transform: translateY(-1px);
    }

    .vibe-more-toggle {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--spacing-sm);
      width: 100%;
      padding: var(--space-3);
      background: none;
      border: 1px dashed var(--color-border-medium);
      border-radius: var(--radius-md);
      color: var(--color-text-muted);
      font-size: var(--text-sm);
      cursor: pointer;
      transition: all var(--duration-fast);
      margin-bottom: var(--spacing-md);
    }

    .vibe-more-toggle:hover {
      background: var(--color-background-secondary);
      color: var(--color-text-primary);
      border-color: var(--color-ferni);
    }

    .vibe-more-toggle svg {
      width: 16px;
      height: 16px;
      transition: transform var(--duration-fast);
    }

    .vibe-more-toggle--expanded svg {
      transform: rotate(180deg);
    }

    .vibe-activity-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
      gap: var(--space-2_5);
      overflow: hidden;
      max-height: 0;
      opacity: 0;
      transition: max-height var(--duration-slow) var(--ease-out-expo),
                  opacity var(--duration-normal),
                  margin var(--duration-normal);
      margin-bottom: 0;
    }

    .vibe-activity-grid--visible {
      max-height: 500px;
      opacity: 1;
      margin-bottom: var(--spacing-lg);
    }

    .vibe-activity {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-1_5);
      padding: var(--space-3) var(--spacing-sm);
      background: var(--color-background-secondary);
      border: 2px solid transparent;
      border-radius: var(--radius-md);
      cursor: pointer;
      transition: all var(--duration-normal);
    }

    .vibe-activity:hover {
      background: var(--color-background-tertiary);
      transform: translateY(-1px);
    }

    .vibe-activity--active {
      background: var(--color-ferni-tint);
      border-color: var(--color-ferni);
    }

    .vibe-activity__icon {
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-secondary);
    }

    .vibe-activity--active .vibe-activity__icon {
      color: var(--persona-text);
    }

    .vibe-activity__icon svg {
      width: 20px;
      height: 20px;
    }

    .vibe-activity__name {
      font-size: var(--text-xs);
      font-weight: var(--font-weight-medium);
      color: var(--color-text-secondary);
      text-align: center;
    }

    .vibe-activity--active .vibe-activity__name {
      color: var(--persona-text);
    }
`;

export function getVibeControlsStyles(): string {
  return VIBE_CONTROLS_STYLES;
}
