import type { OutreachCssTokens } from './types.js';

function getPreviewModalStyles(t: OutreachCssTokens): string {
  return `
    .outreach-preview-overlay {
      position: fixed;
      inset: 0;
      z-index: var(--z-tooltip);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transition: opacity ${t.dur200} ease;
    }
    .outreach-preview-overlay.open { opacity: 1; }
    .outreach-preview-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.cBackdrop};
    }
    .outreach-preview-modal {
      position: relative;
      width: 90%;
      max-width: clamp(294px, 90vw, 420px);
      background: ${t.cBgElevated};
      border: 1px solid ${t.cBorderSubtle};
      border-radius: var(--radius-xl, 20px);
      box-shadow: ${t.shadowModal};
      transform: scale(0.95);
      transition: transform ${t.dur200} ease;
    }
    .outreach-preview-overlay.open .outreach-preview-modal { transform: scale(1); }
    .outreach-preview-header {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 16px;
      border-bottom: 1px solid ${t.cBorder06};
    }
    .outreach-preview-persona {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--persona-text, white);
      font-weight: 600;
      background: var(--persona-primary, var(--color-accent-primary));
    }
    .outreach-preview-title {
      margin: 0;
      font-size: ${t.fs16};
      font-weight: 600;
    }
    .outreach-preview-channel {
      font-size: ${t.fs12};
      color: ${t.cTextMuted};
      text-transform: capitalize;
    }
    .outreach-preview-close {
      margin-left: auto;
      background: none;
      border: none;
      cursor: pointer;
      padding: 8px;
      color: ${t.cTextMuted};
    }
    .outreach-preview-content {
      padding: 20px;
    }
    .outreach-preview-subject {
      font-weight: 600;
      margin: 0 0 12px;
    }
    .outreach-preview-message {
      font-size: ${t.fs15};
      line-height: 1.6;
      white-space: pre-wrap;
    }
    .outreach-preview-footer {
      padding: 12px 16px;
      border-top: 1px solid ${t.cBorder06};
      font-size: ${t.fs13};
      color: ${t.cTextMuted};
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .outreach-preview-footer svg { width: 14px; height: 14px; }
`;
}

function getRescheduleModalStyles(t: OutreachCssTokens): string {
  return `
    .outreach-reschedule-overlay {
      position: fixed;
      inset: 0;
      z-index: var(--z-tooltip);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transition: opacity ${t.dur200} ease;
    }
    .outreach-reschedule-overlay.open { opacity: 1; }
    .outreach-reschedule-modal {
      position: relative;
      width: 90%;
      max-width: min(360px, 100%);
      background: ${t.cBgElevatedAlt};
      border-radius: 16px;
      padding: 24px;
      box-shadow: ${t.shadowReschedule};
      transform: scale(0.95);
      transition: transform ${t.dur200} ease;
    }
    .outreach-reschedule-overlay.open .outreach-reschedule-modal { transform: scale(1); }
    .outreach-reschedule-title {
      font-size: ${t.fs18};
      font-weight: 600;
      margin: 0 0 16px;
      text-align: center;
    }
    .outreach-reschedule-options {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .outreach-reschedule-option {
      padding: 12px 16px;
      background: ${t.cBgBase};
      border: none;
      border-radius: 8px;
      font-size: ${t.fs14};
      cursor: pointer;
      text-align: left;
      transition: background ${t.dur100};
    }
    .outreach-reschedule-option:hover { background: ${t.cHover08}; }
    .outreach-reschedule-cancel {
      margin-top: 12px;
      padding: 10px;
      background: none;
      border: none;
      color: ${t.cTextMuted};
      cursor: pointer;
      width: 100%;
    }
  `;
}

export function getOutreachPreviewStyles(t: OutreachCssTokens): string {
  return getPreviewModalStyles(t) + getRescheduleModalStyles(t);
}
