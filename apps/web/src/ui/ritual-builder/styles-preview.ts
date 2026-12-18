/**
 * Ritual Builder Preview, Theme & Reduced Motion Styles
 *
 * @module ritual-builder/styles-preview
 */

const RITUAL_PREVIEW_STYLES = `
    .ritual-builder__preview {
      padding: var(--ma-rest) var(--ma-silence);
      display: flex;
      flex-direction: column;
      gap: var(--ma-pause);
    }

    .ritual-builder__preview-card {
      padding: var(--ma-rest);
      background: var(--color-background-secondary);
      border-radius: var(--radius-lg);
      border-left: 4px solid var(--color-maya);
    }

    .ritual-builder__preview-card--calendar {
      border-color: var(--color-semantic-success);
    }

    .ritual-builder__preview-header {
      display: flex;
      align-items: center;
      gap: var(--ma-breath);
      margin-bottom: var(--ma-breath);
    }

    .ritual-builder__preview-header h3 {
      flex: 1;
      font-family: var(--font-display);
      font-size: var(--text-base);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-primary);
      margin: 0;
    }

    .ritual-builder__preview-keystone {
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

    .ritual-builder__preview-desc {
      font-family: var(--font-body);
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
      margin: 0 0 var(--ma-pause) 0;
      line-height: var(--leading-relaxed);
    }

    .ritual-builder__preview-calendar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--ma-breath);
      margin-top: var(--ma-pause);
      padding-top: var(--ma-pause);
      border-top: 1px solid var(--color-border-subtle);
    }

    .ritual-builder__preview-calendar-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: var(--text-xs);
      font-weight: var(--font-weight-medium);
      color: var(--color-semantic-success);
      background: var(--color-semantic-success-tint);
      padding: 4px var(--ma-breath);
      border-radius: var(--radius-full);
    }

    .ritual-builder__preview-calendar-badge svg,
    .ritual-builder__preview-tag svg {
      width: 12px;
      height: 12px;
    }

    .ritual-builder__preview-calendar-time,
    .ritual-builder__preview-calendar-reminder {
      font-size: var(--text-xs);
      color: var(--color-text-muted);
    }

    .ritual-builder__preview-meta {
      display: flex;
      flex-wrap: wrap;
      gap: var(--ma-breath);
    }

    .ritual-builder__preview-tag {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      background: var(--color-background-tertiary);
      padding: 4px var(--ma-breath);
      border-radius: var(--radius-full);
    }

    .ritual-builder__habit-loop {
      padding: var(--ma-rest);
      background: var(--color-background-secondary);
      border-radius: var(--radius-lg);
      border: 1px solid var(--color-border-subtle);
    }

    .ritual-builder__habit-loop-title {
      display: flex;
      align-items: center;
      gap: var(--ma-breath);
      font-family: var(--font-display);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-primary);
      margin: 0 0 var(--ma-pause) 0;
    }

    .ritual-builder__habit-loop-title svg {
      color: var(--color-maya-on-surface);
    }

    .ritual-builder__loop-steps {
      display: flex;
      flex-direction: column;
      gap: var(--ma-breath);
    }

    .ritual-builder__loop-step {
      display: flex;
      align-items: flex-start;
      gap: var(--ma-breath);
    }

    .ritual-builder__loop-badge {
      flex-shrink: 0;
      padding: 2px 8px;
      border-radius: var(--radius-sm);
      font-size: var(--text-2xs);
      font-weight: var(--font-weight-semibold);
      text-transform: uppercase;
      letter-spacing: var(--tracking-wider);
    }

    .ritual-builder__loop-badge--cue {
      background: var(--color-peter-tint);
      color: var(--color-peter-on-surface);
    }

    .ritual-builder__loop-badge--routine {
      background: var(--color-maya-tint);
      color: var(--color-maya-on-surface);
    }

    .ritual-builder__loop-badge--reward {
      background: var(--color-jordan-tint);
      color: var(--color-jordan-on-surface);
    }

    .ritual-builder__loop-text {
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
      line-height: 1.4;
    }

    .ritual-builder__loop-arrow {
      display: none;
      color: var(--color-text-dimmed);
    }

    .ritual-builder__outcome-preview {
      display: flex;
      align-items: flex-start;
      gap: var(--ma-pause);
      padding: var(--ma-pause);
      background: linear-gradient(
        135deg,
        var(--color-jordan-tint),
        var(--color-background-secondary)
      );
      border-radius: var(--radius-lg);
      border: 1px solid var(--color-jordan-glow);
    }

    .ritual-builder__outcome-icon {
      width: 36px;
      height: 36px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, var(--color-jordan), var(--color-jordan-secondary));
      border-radius: var(--radius-md);
      color: var(--color-jordan-on-primary);
    }

    .ritual-builder__outcome-content {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .ritual-builder__outcome-label {
      font-size: var(--text-2xs);
      font-weight: var(--font-weight-semibold);
      text-transform: uppercase;
      letter-spacing: var(--tracking-wider);
      color: var(--color-jordan-on-surface);
    }

    .ritual-builder__outcome-text {
      font-size: var(--text-sm);
      color: var(--color-text-primary);
      line-height: 1.4;
    }

    .ritual-builder__maya-guidance {
      display: flex;
      align-items: flex-start;
      gap: var(--ma-breath);
      padding: var(--ma-pause);
      background: var(--color-background-secondary);
      border-radius: var(--radius-lg);
      border-left: 3px solid var(--color-maya);
    }

    .ritual-builder__maya-mini {
      width: 24px;
      height: 24px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--color-maya);
      border-radius: var(--radius-full);
      color: var(--color-maya-on-primary);
    }

    .ritual-builder__maya-note {
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
      line-height: var(--leading-relaxed);
      margin: 0;
      font-style: italic;
    }

    .ritual-builder__actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--ma-pause);
      padding: var(--ma-pause) var(--ma-silence);
      border-top: 1px solid var(--color-border-subtle);
    }

    [data-theme="midnight"] .ritual-builder {
      background: var(--color-background-overlay);
    }

    [data-theme="midnight"] .ritual-builder__wrapper {
      background: var(--color-background-elevated);
      border-color: var(--color-border-medium);
    }

    [data-theme="midnight"] .ritual-builder__bth-footer,
    [data-theme="midnight"] .ritual-builder__preview-tag {
      background: var(--color-background-tertiary);
    }

    @media (prefers-reduced-motion: reduce) {
      .ritual-builder { transition: opacity var(--duration-fast) linear; }
      .ritual-builder__template { opacity: 1; }
      .ritual-builder__template:hover { transform: none; }
      .ritual-builder__input--error { animation: none; }
    }
`;

export function getRitualPreviewStyles(): string {
  return RITUAL_PREVIEW_STYLES;
}
