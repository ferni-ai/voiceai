import type { OutreachCssTokens } from './types.js';

function getOutreachOverlayAndHeaderStyles(t: OutreachCssTokens): string {
  return `
.outreach-schedule-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-tooltip);
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  pointer-events: none;
  transition: opacity ${t.durNormal} var(--ease-standard);
}

.outreach-schedule-overlay.open {
  opacity: 1;
  pointer-events: auto;
}

.outreach-schedule-backdrop {
  position: absolute;
  inset: 0;
  background: ${t.cBackdrop};
}

.outreach-schedule-modal {
  position: relative;
  width: 90%;
  max-width: clamp(392px, 90vw, 560px);
  max-height: 80vh;
  background: ${t.cBgElevated};
  border: 1px solid ${t.cBorderSubtle};
  border-radius: var(--radius-xl, 20px);
  box-shadow: ${t.shadowModal};
  display: flex;
  flex-direction: column;
  transform: scale(0.95);
  transition: transform ${t.durNormal} var(--ease-spring);
}

.outreach-schedule-overlay.open .outreach-schedule-modal {
  transform: scale(1);
}

.outreach-schedule-header {
  padding: 24px 24px 16px;
  border-bottom: 1px solid ${t.cBorder06};
}

.outreach-schedule-header-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}

.outreach-schedule-eyebrow {
  font-size: ${t.fs11};
  font-weight: 600;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--color-text-secondary);
}

.outreach-schedule-title {
  font-size: ${t.fs24};
  font-weight: 600;
  color: ${t.cTextPrimary};
  margin: 0;
  display: flex;
  align-items: center;
  gap: 10px;
}

.outreach-schedule-close {
  background: none;
  border: none;
  padding: 8px;
  cursor: pointer;
  color: ${t.cTextMuted};
  border-radius: var(--radius-md, 8px);
  transition: background ${t.durFast}, color ${t.durFast};
}

.outreach-schedule-close:hover {
  background: ${t.cHover05};
  color: ${t.cTextPrimary};
}
`;
}

function getOutreachTabsAndEmptyStyles(t: OutreachCssTokens): string {
  return `
.outreach-schedule-tabs {
  display: flex;
  gap: 4px;
  margin-top: 16px;
}

.outreach-schedule-tab {
  flex: 1;
  padding: 10px 16px;
  background: transparent;
  border: none;
  border-radius: var(--radius-md, 8px);
  font-size: ${t.fs14};
  font-weight: 500;
  color: ${t.cTextSecondary};
  cursor: pointer;
  transition: all ${t.durFast};
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.outreach-schedule-tab:hover {
  background: ${t.cHover04};
}

.outreach-schedule-tab.active {
  background: ${t.cPersonaPrimary};
  color: white;
}

.outreach-schedule-tab svg {
  width: 16px;
  height: 16px;
}

.outreach-schedule-content {
  flex: 1;
  overflow-y: auto;
  padding: 16px 24px 24px;
}

.outreach-schedule-empty {
  text-align: center;
  padding: 48px 24px;
  color: ${t.cTextMuted};
}

.outreach-schedule-empty-icon {
  width: 48px;
  height: 48px;
  margin: 0 auto 16px;
  opacity: 0.5;
}

.outreach-schedule-empty-text {
  font-size: ${t.fs15};
  margin: 0 0 8px;
}
`;
}

export function getOutreachShellStyles(t: OutreachCssTokens): string {
  return getOutreachOverlayAndHeaderStyles(t) + getOutreachTabsAndEmptyStyles(t);
}
