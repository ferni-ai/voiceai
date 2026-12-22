/**
 * Dev Panel Avatar, Lamp, Handoff, Expression & Emotion Button Styles
 *
 * Uses design-system custom properties exclusively (zero hardcoded design values).
 */

import { DURATION, EASING } from '../../../config/animation-constants.js';

export function buildEffectStyles(): string {
  const fastTransition = `all ${DURATION.FAST}ms ${EASING.STANDARD}`;

  return `
    /* Soul & Delight */
    .dev-section--soul {
      background: linear-gradient(135deg, var(--color-accent-subtle), var(--color-semantic-warning-tint));
      border-radius: var(--radius-lg, 12px);
      padding: var(--space-3, 12px);
      margin: 0 calc(var(--space-4, 16px) * -1);
      margin-bottom: var(--space-5, 20px);
    }

    .dev-soul-buttons,
    .dev-lamp-buttons,
    .dev-handoff-buttons,
    .dev-expression-buttons,
    .dev-music-buttons,
    .dev-emotion-buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--dev-btn-gap);
    }

    .dev-soul-btn,
    .dev-lamp-btn,
    .dev-handoff-btn,
    .dev-expression-btn,
    .dev-music-btn,
    .dev-emotion-btn,
    .dev-reaction-btn,
    .dev-flash-btn {
      display: flex;
      align-items: center;
      gap: var(--dev-btn-gap);
      padding: var(--dev-btn-padding-y) var(--dev-btn-padding-x);
      border-radius: var(--radius-md, 8px);
      font-size: var(--text-xs);
      font-weight: 500;
      cursor: pointer;
      transition: ${fastTransition};
    }

    .dev-soul-btn svg,
    .dev-lamp-btn svg,
    .dev-handoff-btn svg,
    .dev-expression-btn svg,
    .dev-music-btn svg,
    .dev-emotion-btn svg,
    .dev-reaction-btn svg,
    .dev-flash-btn svg {
      width: var(--dev-icon-sm);
      height: var(--dev-icon-sm);
      flex-shrink: 0;
    }

    .dev-soul-btn { background: var(--color-accent-subtle); border: 1px solid var(--dev-accent-border); color: var(--dev-success-sage); }
    .dev-soul-btn:hover,
    .dev-soul-btn:focus { background: var(--color-accent-glow); border-color: var(--dev-accent); transform: scale(1.02); box-shadow: var(--shadow-glow); }

    .dev-soul-btn:active,
    .dev-lamp-btn:active,
    .dev-expression-btn:active,
    .dev-music-btn:active,
    .dev-emotion-btn:active { transform: scale(0.98); }

    .dev-soul-btn--primary { background: var(--color-accent-glow); border-color: var(--dev-accent); color: var(--color-text-primary); font-weight: 600; }

    /* Avatar Lamp */
    .dev-section--lamp {
      background: linear-gradient(135deg, var(--color-semantic-warning-tint), var(--color-tonal-surface1-background));
      border-radius: var(--radius-lg, 12px);
      padding: var(--space-3, 12px);
      margin: 0 calc(var(--space-4, 16px) * -1);
      margin-bottom: var(--space-5, 20px);
    }

    .dev-lamp-btn { background: var(--color-semantic-warning-tint); border: 1px solid var(--color-semantic-warning-glow); color: var(--color-semantic-warning); }
    .dev-lamp-btn:hover,
    .dev-lamp-btn:focus { background: var(--color-semantic-warning-glow); border-color: var(--color-semantic-warning); transform: scale(1.02); }
    .dev-lamp-btn--primary { background: var(--color-semantic-warning-glow); border-color: var(--color-semantic-warning); color: var(--color-text-primary); font-weight: 600; }

    /* Handoff Buttons */
    .dev-handoff-btn { background: var(--color-accent-subtle); border: 1px solid var(--dev-accent-border); color: var(--dev-success-sage); }
    .dev-handoff-btn:hover,
    .dev-handoff-btn:focus { background: var(--color-accent-glow); border-color: var(--dev-accent); }

    /* Expression Buttons & Variants */
    .dev-expression-btn { background: var(--color-semantic-warning-tint); border: 1px solid var(--color-semantic-warning-glow); color: var(--color-semantic-warning); }
    .dev-expression-btn:hover,
    .dev-expression-btn:focus { background: var(--color-semantic-warning-glow); border-color: var(--color-semantic-warning); transform: scale(1.02); }

    .dev-expression-btn--feedback,
    .dev-expression-btn--ripple,
    .dev-expression-btn--arc { background: var(--color-semantic-info-tint); border-color: var(--color-semantic-info-glow); color: var(--color-semantic-info); }
    .dev-expression-btn--feedback:hover,
    .dev-expression-btn--ripple:hover,
    .dev-expression-btn--arc:hover { background: var(--color-semantic-info-glow); border-color: var(--color-semantic-info); }

    .dev-expression-btn--mode { background: var(--color-semantic-success-tint); border-color: var(--color-semantic-success-glow); color: var(--color-semantic-success); }
    .dev-expression-btn--mode:hover { background: var(--color-semantic-success-glow); border-color: var(--color-semantic-success); }

    .dev-expression-btn--greeting,
    .dev-expression-btn--narrative,
    .dev-expression-btn--wrap-up { background: var(--color-semantic-warning-tint); border-color: var(--color-semantic-warning-glow); color: var(--color-natural-warm-amber-light); }
    .dev-expression-btn--greeting:hover,
    .dev-expression-btn--narrative:hover,
    .dev-expression-btn--wrap-up:hover { background: var(--color-semantic-warning-glow); border-color: var(--color-semantic-warning); }

    .dev-expression-btn--celebrate,
    .dev-expression-btn--dramatic,
    .dev-expression-btn--ring { background: var(--color-semantic-error-tint); border-color: var(--color-semantic-error-glow); color: var(--color-semantic-error); }
    .dev-expression-btn--celebrate:hover,
    .dev-expression-btn--dramatic:hover,
    .dev-expression-btn--ring:hover { background: var(--color-semantic-error-glow); border-color: var(--color-semantic-error); }

    .dev-expression-btn--solstice { background: linear-gradient(135deg, var(--color-semantic-info-tint), var(--color-semantic-warning-tint)); border-color: var(--color-semantic-warning); color: var(--color-text-primary); }

    .dev-expression-btn--thinking,
    .dev-music-btn { background: var(--color-tonal-surface2-background); border: 1px solid var(--color-border-medium); color: var(--color-text-secondary); }
    .dev-expression-btn--thinking:hover,
    .dev-music-btn:hover { background: var(--color-tonal-surface-hover-background); border-color: var(--color-border-strong); transform: scale(1.02); }

    .dev-expression-btn--wrap-up.dev-expression-btn--reset { background: var(--color-tonal-surface2-background); border-color: var(--color-border-subtle); color: var(--color-text-muted); }

    .dev-narrative-stats { margin-bottom: var(--space-3, 12px); }

    /* Emotion System Buttons */
    .dev-emotion-btn { background: var(--color-accent-subtle); border: 1px solid var(--dev-accent-border); color: var(--dev-accent-bright); }
    .dev-emotion-btn:hover { background: var(--color-accent-glow); transform: scale(1.02); }
    .dev-reaction-btn { background: var(--color-semantic-error-tint); border: 1px solid var(--color-semantic-error-glow); color: var(--color-semantic-error); }
    .dev-reaction-btn:hover { background: var(--color-semantic-error-glow); transform: scale(1.02); }
    .dev-flash-btn { background: var(--color-semantic-warning-tint); border: 1px solid var(--color-semantic-warning-glow); color: var(--color-semantic-warning); }
    .dev-flash-btn:hover { background: var(--color-semantic-warning-glow); transform: scale(1.02); }
  `;
}
