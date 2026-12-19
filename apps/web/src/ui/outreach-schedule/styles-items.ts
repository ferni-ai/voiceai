import type { OutreachCssTokens } from './types.js';

function getOutreachCardStyles(t: OutreachCssTokens): string {
  return `/* The button is display: flex (block-level), so text-align can't center it */
.outreach-schedule-empty-action { flex: none; margin: 16px auto 0; min-height: 44px; padding: 0 20px; }

.outreach-item {
  padding: 16px;
  background: ${t.cBgBase};
  border-radius: var(--radius-lg, 12px);
  margin-bottom: 12px;
  transition: transform ${t.durFast}, box-shadow ${t.durFast};
}

.outreach-item:hover {
  transform: translateY(-2px);
  box-shadow: ${t.shadowItemHover};
}

.outreach-item:last-child {
  margin-bottom: 0;
}

.outreach-item-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.outreach-item-persona {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: ${t.fs14};
  font-weight: 600;
  color: var(--persona-text, white);
  background: var(--persona-primary, var(--color-accent-primary));
}

.outreach-item-info {
  flex: 1;
  min-width: 0;
}

.outreach-item-persona-name {
  font-size: ${t.fs14};
  font-weight: 600;
  color: ${t.cTextPrimary};
  margin: 0 0 2px;
}

.outreach-item-meta {
  font-size: ${t.fs12};
  color: ${t.cTextMuted};
  display: flex;
  align-items: center;
  gap: 8px;
}

.outreach-item-channel {
  display: flex;
  align-items: center;
  gap: 4px;
}

.outreach-item-channel svg {
  width: 12px;
  height: 12px;
}

.outreach-item-time {
  display: flex;
  align-items: center;
  gap: 4px;
}

.outreach-item-time svg {
  width: 12px;
  height: 12px;
}

.outreach-item-priority {
  font-size: ${t.fs10};
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 4px;
  text-transform: uppercase;
}

.outreach-item-priority.high {
  background: ${t.cErrGlow10};
  color: ${t.cErrText};
}

.outreach-item-priority.medium {
  background: ${t.cWarnGlow10};
  color: ${t.cWarnText};
}

.outreach-item-priority.low {
  background: ${t.cSuccessGlow10};
  color: ${t.cSuccessText};
}
`;
}

function getOutreachActionsAndStatusStyles(t: OutreachCssTokens): string {
  return `
.outreach-item-preview {
  font-size: ${t.fs14};
  color: ${t.cTextSecondary};
  line-height: 1.5;
  margin: 0 0 12px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.outreach-item-reason {
  font-size: ${t.fs12};
  color: ${t.cTextMuted};
  font-style: italic;
  margin: 0 0 12px;
}

.outreach-item-actions {
  display: flex;
  gap: 8px;
}

.outreach-item-btn {
  flex: 1;
  padding: 8px 12px;
  border: none;
  border-radius: var(--radius-md, 8px);
  font-size: ${t.fs13};
  font-weight: 500;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: all ${t.durFast};
}

.outreach-item-btn svg {
  width: 14px;
  height: 14px;
}

.outreach-item-btn--preview {
  background: ${t.cHover04};
  color: ${t.cTextSecondary};
}

.outreach-item-btn--preview:hover {
  background: ${t.cHover08};
}

.outreach-item-btn--reschedule {
  background: ${t.cPersonaPrimary};
  color: white;
}

.outreach-item-btn--reschedule:hover {
  filter: brightness(1.1);
}

.outreach-item-btn--cancel {
  background: ${t.cErrGlow10};
  color: ${t.cErrText};
}

.outreach-item-btn--cancel:hover {
  background: ${t.cErrGlow20};
}

.outreach-item-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: ${t.fs12};
  font-weight: 500;
  padding: 4px 8px;
  border-radius: 4px;
}

.outreach-item-status.delivered {
  background: ${t.cSuccessGlow10};
  color: ${t.cSuccessText};
}

.outreach-item-status.opened {
  background: ${t.cInfoGlow10};
  color: ${t.cInfoText};
}

.outreach-item-status.responded {
  background: ${t.cPersonaGlow10};
  color: var(--color-accent-text);
}

.outreach-item-status.failed {
  background: ${t.cErrGlow10};
  color: ${t.cErrText};
}

@media (prefers-color-scheme: dark) {
  .outreach-schedule-modal {
    background: ${t.cBgElevatedDark};
  }
  
  .outreach-item {
    background: ${t.cDarkItemBg};
  }
}
`;
}

export function getOutreachItemsStyles(t: OutreachCssTokens): string {
  return getOutreachCardStyles(t) + getOutreachActionsAndStatusStyles(t);
}
