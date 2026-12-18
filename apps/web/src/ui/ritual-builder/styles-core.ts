/**
 * Ritual Builder Core Styles (Overlay, Header, Maya Intro, Templates)
 *
 * 100% design-system token driven — zero hardcoded colors or !important.
 *
 * @module ritual-builder/styles-core
 */

const RITUAL_CORE_STYLES = `
    .ritual-builder {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: var(--ma-rest);
      background: var(--color-utility-backdrop);
      opacity: 0;
      visibility: hidden;
      transition:
        opacity var(--duration-slow) var(--ease-standard),
        visibility var(--duration-slow);
    }

    .ritual-builder--visible {
      opacity: 1;
      visibility: visible;
    }

    .ritual-builder__wrapper {
      width: 100%;
      max-width: clamp(294px, 90vw, 420px);
      max-height: 90vh;
      overflow-y: auto;
      background: var(--color-background-elevated);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-xl);
      box-shadow: var(--shadow-2xl);
    }

    .ritual-builder__header {
      display: flex;
      align-items: center;
      gap: var(--ma-pause);
      padding: var(--ma-rest) var(--ma-silence);
      border-bottom: 1px solid var(--color-border-subtle);
    }

    .ritual-builder__header h2 {
      flex: 1;
      font-family: var(--font-display);
      font-size: var(--text-lg);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-primary);
      margin: 0;
      letter-spacing: var(--tracking-tight);
    }

    .ritual-builder__intro {
      padding: var(--ma-pause) var(--ma-silence);
      font-family: var(--font-body);
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
      margin: 0;
      line-height: var(--leading-relaxed);
    }

    .ritual-builder__maya-intro {
      display: flex;
      gap: var(--ma-pause);
      padding: var(--ma-pause) var(--ma-silence);
      background: linear-gradient(
        135deg,
        var(--color-maya-tint),
        var(--color-background-secondary)
      );
      border-radius: var(--radius-lg);
      margin: var(--ma-pause) var(--ma-silence);
    }

    .ritual-builder__maya-avatar {
      width: 36px;
      height: 36px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, var(--color-maya), var(--color-maya-secondary));
      border-radius: var(--radius-full);
      color: var(--color-maya-on-primary);
    }

    .ritual-builder__maya-message {
      flex: 1;
    }

    .ritual-builder__maya-text {
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
      line-height: var(--leading-relaxed);
      margin: 0;
    }

    .ritual-builder__maya-text em {
      color: var(--color-maya-on-surface);
      font-style: normal;
      font-weight: var(--font-weight-medium);
    }

    .ritual-builder__templates-list {
      display: flex;
      flex-direction: column;
      gap: var(--ma-pause);
      padding: 0 var(--ma-silence) var(--ma-pause);
    }

    .ritual-builder__template-card {
      display: flex;
      flex-direction: column;
      gap: var(--ma-breath);
      padding: var(--ma-rest);
      background: var(--color-background-secondary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-lg);
      cursor: pointer;
      text-align: left;
      transition:
        background var(--duration-fast) var(--ease-gentle),
        transform var(--duration-fast) var(--ease-spring),
        border-color var(--duration-fast) var(--ease-gentle),
        box-shadow var(--duration-fast) var(--ease-gentle);
    }

    .ritual-builder__template-card:hover {
      background: var(--color-background-tertiary);
      border-color: var(--color-maya);
      transform: translateY(-2px);
      box-shadow: var(--shadow-md);
    }

    .ritual-builder__template-card:active {
      transform: scale(0.99);
    }

    .ritual-builder__template-header {
      display: flex;
      align-items: flex-start;
      gap: var(--ma-pause);
    }

    .ritual-builder__template-icon {
      width: 40px;
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--color-maya-tint);
      border-radius: var(--radius-md);
      color: var(--color-maya-on-surface);
      flex-shrink: 0;
    }

    .ritual-builder__template-icon svg {
      width: 22px;
      height: 22px;
    }

    .ritual-builder__template-title-row {
      flex: 1;
      display: flex;
      align-items: center;
      gap: var(--ma-breath);
      flex-wrap: wrap;
    }

    .ritual-builder__template-name {
      font-family: var(--font-display);
      font-size: var(--text-base);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-primary);
    }

    .ritual-builder__keystone-badge {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 2px 8px;
      background: var(--color-maya-tint);
      border-radius: var(--radius-full);
      font-size: var(--text-2xs);
      font-weight: var(--font-weight-semibold);
      color: var(--color-maya-on-surface);
      text-transform: uppercase;
      letter-spacing: var(--tracking-wider);
    }

    .ritual-builder__keystone-badge svg {
      fill: currentColor;
      stroke: none;
    }

    .ritual-builder__template-desc {
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
      line-height: var(--leading-relaxed);
      margin: 0;
    }

    .ritual-builder__tiny-hint {
      display: flex;
      align-items: baseline;
      gap: var(--ma-breath);
      margin-top: var(--ma-breath);
    }

    .ritual-builder__tiny-label {
      font-size: var(--text-2xs);
      font-weight: var(--font-weight-semibold);
      text-transform: uppercase;
      letter-spacing: var(--tracking-wider);
      color: var(--color-maya-on-surface);
      flex-shrink: 0;
    }

    .ritual-builder__tiny-text {
      font-size: var(--text-xs);
      color: var(--color-text-secondary);
    }

    .ritual-builder__template-meta {
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      padding-top: var(--ma-breath);
      border-top: 1px solid var(--color-border-subtle);
      margin-top: var(--ma-breath);
    }

    .ritual-builder__template-meta svg {
      width: 12px;
      height: 12px;
    }

    .ritual-builder__bth-footer {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--ma-breath);
      padding: var(--ma-pause) var(--ma-silence);
      background: var(--color-background-secondary);
      border-top: 1px solid var(--color-border-subtle);
      font-size: var(--text-xs);
      color: var(--color-text-muted);
    }

    .ritual-builder__bth-icon {
      font-size: var(--text-sm);
    }

    .ritual-builder__bth-text {
      font-style: italic;
    }
`;

export function getRitualCoreStyles(): string {
  return RITUAL_CORE_STYLES;
}
