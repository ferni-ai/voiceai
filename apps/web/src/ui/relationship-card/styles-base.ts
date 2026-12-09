import { DURATION, EASING } from '../../config/animation-constants.js';

export const REL_CARD_BASE_STYLES = `
    /* =========================================================================
       RELATIONSHIP CARD - "Better Than Human" Unified View
       ========================================================================= */

    .relationship-card-overlay {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      pointer-events: none;
      transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    .relationship-card-overlay.open {
      opacity: 1;
      pointer-events: auto;
    }

    .relationship-card-backdrop {
      position: absolute;
      inset: 0;
      background: rgba(44, 37, 32, 0.75);
    }

    .relationship-card {
      position: relative;
      width: 94%;
      max-width: clamp(476px, 90vw, 680px);
      max-height: 90vh;
      background: var(--color-bg-elevated, #FFFDFB);
      border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.08));
      border-radius: var(--radius-xl, 20px);
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: scale(0.96) translateY(8px);
      transition: transform ${DURATION.NORMAL}ms ${EASING.SPRING};
    }

    .relationship-card-overlay.open .relationship-card {
      transform: scale(1) translateY(0);
    }

    /* =========================================================================
       HEADER
       ========================================================================= */

    .rc-header {
      position: relative;
      padding: var(--space-6, 1.5rem);
      background: linear-gradient(
        135deg,
        var(--persona-tint, rgba(74, 103, 65, 0.08)) 0%,
        transparent 60%
      );
      border-bottom: 1px solid var(--color-border, rgba(44, 37, 32, 0.08));
    }

    .rc-close {
      position: absolute;
      top: var(--space-4, 1rem);
      right: var(--space-4, 1rem);
      width: var(--space-10, 2.5rem);
      height: var(--space-10, 2.5rem);
      border: none;
      background: transparent;
      border-radius: var(--radius-full, 50%);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-muted, #a89b8c);
      transition: background ${DURATION.FAST}ms, color ${DURATION.FAST}ms;
    }

    .rc-close:hover {
      background: var(--color-bg-tertiary, rgba(44, 37, 32, 0.06));
      color: var(--color-text-primary, #2C2520);
    }

    .rc-close:focus-visible {
      outline: 2px solid var(--persona-primary, #4a6741);
      outline-offset: 2px;
    }

    .rc-person {
      display: flex;
      align-items: flex-start;
      gap: var(--space-5, 1.25rem);
    }

    .rc-avatar {
      position: relative;
      width: 72px;
      height: 72px;
      border-radius: var(--radius-full, 50%);
      background: linear-gradient(
        135deg,
        var(--persona-primary, #4a6741),
        var(--persona-secondary, #3d5a35)
      );
      color: white;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: var(--text-2xl, 1.5rem);
      flex-shrink: 0;
      box-shadow: var(--shadow-md);
      cursor: pointer;
      overflow: hidden;
    }

    .rc-avatar img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .rc-avatar-overlay {
      position: absolute;
      inset: 0;
      background: rgba(0, 0, 0, 0.5);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transition: opacity ${DURATION.FAST}ms ${EASING.STANDARD};
      color: white;
    }

    .rc-avatar:hover .rc-avatar-overlay {
      opacity: 1;
    }

    .rc-avatar-input {
      display: none;
    }

    .rc-info {
      flex: 1;
      min-width: 0;
    }

    .rc-name {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-2xl, 1.5rem);
      font-weight: 700;
      color: var(--color-text-primary, #2C2520);
      margin: 0 0 var(--space-1, 0.25rem);
      line-height: 1.2;
    }

    .rc-relationship-type {
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-secondary, #5a4a42);
      text-transform: capitalize;
      margin-bottom: var(--space-3, 0.75rem);
    }

    .rc-strength {
      display: flex;
      align-items: center;
      gap: var(--space-3, 0.75rem);
    }

    .rc-strength-bar {
      flex: 1;
      max-width: min(140px, 100%);
      height: 6px;
      background: var(--color-border, rgba(44, 37, 32, 0.12));
      border-radius: var(--radius-full, 50%);
      overflow: hidden;
    }

    .rc-strength-fill {
      height: 100%;
      border-radius: var(--radius-full, 50%);
      transition: width ${DURATION.SLOW}ms ${EASING.STANDARD};
    }

    .rc-strength-label {
      font-size: var(--text-xs, 0.75rem);
      color: var(--color-text-muted, #a89b8c);
      display: flex;
      align-items: center;
      gap: var(--space-1, 0.25rem);
    }

    .rc-strength-trend {
      display: flex;
      align-items: center;
    }

    .rc-strength-trend.growing { color: var(--persona-primary, #4a6741); }
    .rc-strength-trend.fading { color: var(--color-semantic-error, #c44); }
    .rc-strength-trend.stable { color: var(--color-text-muted, #a89b8c); }

    .rc-last-contact {
      font-size: var(--text-xs, 0.75rem);
      color: var(--color-text-muted, #a89b8c);
      margin-top: var(--space-2, 0.5rem);
    }

    .rc-quick-actions {
      display: flex;
      gap: var(--space-2, 0.5rem);
      margin-top: var(--space-4, 1rem);
    }

    .rc-quick-action {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-1-5, 0.375rem);
      padding: var(--space-2, 0.5rem) var(--space-3, 0.75rem);
      border: 1px solid var(--color-border, rgba(44, 37, 32, 0.15));
      border-radius: var(--radius-lg, 1rem);
      background: var(--color-background-elevated, #FFFDFB);
      color: var(--color-text-secondary, #5a4a42);
      font-size: var(--text-xs, 0.75rem);
      font-weight: 500;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .rc-quick-action:hover {
      border-color: var(--persona-primary, #4a6741);
      color: var(--persona-primary, #4a6741);
      background: var(--persona-tint, rgba(74, 103, 65, 0.05));
    }

    .rc-quick-action:focus-visible {
      outline: 2px solid var(--persona-primary, #4a6741);
      outline-offset: 2px;
    }`;
