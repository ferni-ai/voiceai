export const REL_CARD_CONTENT_STYLES = `
    /* =========================================================================
       CONTENT AREA & TIMELINE
       ========================================================================= */

    .rc-content {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-5, 1.25rem) var(--space-6, 1.5rem);
    }

    .rc-section {
      margin-bottom: var(--space-6, 1.5rem);
    }

    .rc-section:last-child {
      margin-bottom: 0;
    }

    .rc-section-title {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--color-text-muted, #a89b8c);
      margin-bottom: var(--space-3, 0.75rem);
      display: flex;
      align-items: center;
      gap: var(--space-2, 0.5rem);
    }

    .rc-section-title svg {
      width: 14px;
      height: 14px;
    }

    .rc-timeline-item {
      display: flex;
      gap: var(--space-3, 0.75rem);
      padding: var(--space-3, 0.75rem) 0;
      border-bottom: 1px solid var(--color-border, rgba(44, 37, 32, 0.06));
    }

    .rc-timeline-item:last-child {
      border-bottom: none;
    }

    .rc-timeline-icon {
      width: 36px;
      height: 36px;
      border-radius: var(--radius-lg, 1rem);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .rc-timeline-icon.outbound {
      background: var(--persona-tint, rgba(74, 103, 65, 0.1));
      color: var(--persona-primary, #4a6741);
    }

    .rc-timeline-icon.inbound {
      background: rgba(184, 149, 106, 0.12);
      color: var(--nayan-primary, #b8956a);
    }

    .rc-timeline-icon.mutual {
      background: rgba(90, 107, 138, 0.1);
      color: var(--alex-primary, #5a6b8a);
    }

    .rc-timeline-icon svg {
      width: 18px;
      height: 18px;
    }

    .rc-timeline-content {
      flex: 1;
      min-width: 0;
    }

    .rc-timeline-title {
      font-weight: 500;
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-primary, #2C2520);
      line-height: 1.4;
    }

    .rc-timeline-meta {
      font-size: var(--text-xs, 0.75rem);
      color: var(--color-text-muted, #a89b8c);
      margin-top: var(--space-0-5, 0.125rem);
      display: flex;
      align-items: center;
      gap: var(--space-2, 0.5rem);
    }

    .rc-timeline-summary {
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-secondary, #5a4a42);
      margin-top: var(--space-2, 0.5rem);
      line-height: 1.5;
    }

    .rc-timeline-topics {
      display: flex;
      gap: var(--space-1, 0.25rem);
      flex-wrap: wrap;
      margin-top: var(--space-2, 0.5rem);
    }

    .rc-topic-tag {
      padding: var(--space-0-5, 0.125rem) var(--space-2, 0.5rem);
      background: var(--persona-tint, rgba(74, 103, 65, 0.08));
      border-radius: var(--radius-full, 50%);
      font-size: var(--text-xs, 0.75rem);
      color: var(--persona-primary, #4a6741);
      font-weight: 500;
    }

    .rc-sentiment-dot {
      width: 6px;
      height: 6px;
      border-radius: var(--radius-full, 50%);
    }

    .rc-sentiment-dot.positive { background: var(--persona-primary, #4a6741); }
    .rc-sentiment-dot.neutral { background: var(--color-text-muted, #352e28); }
    .rc-sentiment-dot.negative { background: var(--color-semantic-error, #c44); }

    /* =========================================================================
       GIFTS, EVENTS, NOTES, EMPTY, RESPONSIVE
       ========================================================================= */

    .rc-gift-item {
      display: flex;
      align-items: flex-start;
      gap: var(--space-3, 0.75rem);
      padding: var(--space-3, 0.75rem);
      background: var(--color-bg-secondary, rgba(250, 248, 245, 0.5));
      border-radius: var(--radius-lg, 1rem);
      margin-bottom: var(--space-2, 0.5rem);
    }

    .rc-gift-direction {
      width: 36px;
      height: 36px;
      border-radius: var(--radius-lg, 1rem);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .rc-gift-direction.given {
      background: var(--persona-tint, rgba(74, 103, 65, 0.1));
      color: var(--persona-primary, #4a6741);
    }

    .rc-gift-direction.received {
      background: rgba(184, 149, 106, 0.12);
      color: var(--nayan-primary, #b8956a);
    }

    .rc-gift-direction svg {
      width: 18px;
      height: 18px;
    }

    .rc-gift-info {
      flex: 1;
      min-width: 0;
    }

    .rc-gift-name {
      font-weight: 600;
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-primary, #2C2520);
    }

    .rc-gift-meta {
      font-size: var(--text-xs, 0.75rem);
      color: var(--color-text-muted, #a89b8c);
      margin-top: var(--space-0-5, 0.125rem);
    }

    .rc-gift-reaction {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1, 0.25rem);
      padding: var(--space-1, 0.25rem) var(--space-2, 0.5rem);
      background: var(--persona-tint, rgba(74, 103, 65, 0.08));
      border-radius: var(--radius-full, 50%);
      font-size: var(--text-xs, 0.75rem);
      font-weight: 500;
      margin-top: var(--space-2, 0.5rem);
    }

    .rc-gift-reaction.loved { color: var(--persona-primary, #4a6741); }
    .rc-gift-reaction.liked { color: var(--alex-primary, #5a6b8a); }
    .rc-gift-reaction.neutral { color: var(--color-text-muted, #a89b8c); }
    .rc-gift-reaction.disliked { color: var(--color-semantic-error, #c44); }

    .rc-event-item {
      display: flex;
      align-items: center;
      gap: var(--space-3, 0.75rem);
      padding: var(--space-3, 0.75rem) 0;
      border-bottom: 1px solid var(--color-border, rgba(44, 37, 32, 0.06));
    }

    .rc-event-item:last-child {
      border-bottom: none;
    }

    .rc-date-item {
      display: flex;
      align-items: center;
      gap: var(--space-3, 0.75rem);
      padding: var(--space-2, 0.5rem) 0;
    }

    .rc-date-label {
      font-size: var(--text-sm, 0.875rem);
      font-weight: 500;
      color: var(--color-text-primary, #2C2520);
      min-width: 90px;
    }

    .rc-date-value {
      flex: 1;
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-muted, #a89b8c);
    }

    .rc-date-badge {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      color: var(--persona-primary, #4a6741);
      background: var(--persona-tint, rgba(74, 103, 65, 0.1));
      padding: var(--space-0-5, 0.125rem) var(--space-2, 0.5rem);
      border-radius: var(--radius-full, 9999px);
    }`;
