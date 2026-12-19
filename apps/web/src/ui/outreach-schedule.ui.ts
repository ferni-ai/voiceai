/**
 * Outreach Schedule UI
 *
 * Shows users their upcoming check-ins and allows them to:
 * - View scheduled outreach
 * - Reschedule or cancel
 * - Preview what messages will say
 * - See recent outreach history
 */

import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { closeOnEscape } from '../utils/accessibility.js';
import { apiGet } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import {
  fetchOutreachHistory,
  PANEL_READ_OPTIONS,
  setPanelState,
  showHistory,
  showLoadProblem,
  toLoaded,
  type Loaded,
} from './outreach-history-view.js';
import { HISTORY_LOOK } from './outreach-schedule/icons-and-format.js';
import {
  renderOutreachModalMarkup,
  renderUpcomingList,
  showOutreachPreview,
  showOutreachReschedule,
} from './outreach-schedule/render-and-overlays.js';
import { getOutreachItemsStyles } from './outreach-schedule/styles-items.js';
import { getOutreachPreviewStyles } from './outreach-schedule/styles-overlays.js';
import { getOutreachShellStyles } from './outreach-schedule/styles-shell.js';
import type { OutreachCssTokens, ScheduledOutreach } from './outreach-schedule/types.js';
import { cancelUpcomingItem } from './upcoming-outreach-actions.js';
import { toUpcomingOutreachItem } from './upcoming-outreach-item.js';

const log = createLogger('OutreachScheduleUI');
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

const OUTREACH_CSS_TOKENS: OutreachCssTokens = {
  durNormal: 'var(--duration-normal, 200ms)',
  durFast: 'var(--duration-fast, 100ms)',
  dur200: '200ms',
  dur100: '100ms',
  shadowModal: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  shadowItemHover: '0 4px 12px rgba(0,0,0,0.08)',
  shadowReschedule: '0 20px 40px rgba(0,0,0,0.2)',
  cBackdrop: 'rgba(44, 37, 32, 0.75)',
  cBgElevated: 'var(--color-bg-elevated, #FFFDFB)',
  cBgElevatedAlt: 'var(--color-background-elevated, #FFFDFB)',
  cBgElevatedDark: 'var(--color-background-elevated, #3d3530)',
  cBgBase: 'var(--color-background, #F5F1E8)',
  cBorderSubtle: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  cBorder06: 'rgba(0,0,0,0.06)',
  cHover05: 'rgba(0,0,0,0.05)',
  cHover04: 'rgba(0,0,0,0.04)',
  cHover08: 'rgba(0,0,0,0.08)',
  cDarkItemBg: 'rgba(0,0,0,0.2)',
  cTextPrimary: 'var(--color-text-primary, #2C2520)',
  cTextSecondary: 'var(--color-text-secondary, #666)',
  cTextMuted: 'var(--color-text-muted, #888)',
  cPersonaPrimary: 'var(--persona-primary, #4a6741)',
  cErrGlow10: 'var(--color-semantic-error-glow, rgba(239, 68, 68, 0.1))',
  cErrGlow20: 'var(--color-semantic-error-glow, rgba(239, 68, 68, 0.2))',
  cErrText: 'var(--color-semantic-error, #dc2626)',
  cWarnGlow10: 'var(--color-semantic-warning-glow, rgba(245, 158, 11, 0.1))',
  cWarnText: 'var(--color-semantic-warning, #d97706)',
  cSuccessGlow10: 'var(--color-semantic-success-glow, rgba(34, 197, 94, 0.1))',
  cSuccessText: 'var(--color-semantic-success, #16a34a)',
  cInfoGlow10: 'var(--color-semantic-info-glow, rgba(59, 130, 246, 0.1))',
  cInfoText: 'var(--color-semantic-info, #2563eb)',
  cPersonaGlow10: 'var(--persona-glow, rgba(74, 103, 65, 0.1))',
  fs10: '10px',
  fs11: '11px',
  fs12: '12px',
  fs13: '13px',
  fs14: '14px',
  fs15: '15px',
  fs16: '16px',
  fs18: '18px',
  fs24: '24px',
};

// Kept inline for design-audit-contrast-batch2.test.ts AA contrast verification
const EMPTY_SUBTEXT_RULE = `
.outreach-schedule-empty-subtext {
  font-size: 13px;
  color: var(--color-text-secondary);
}
`;

let modalContainer: HTMLElement | null = null;
let releaseEscape: (() => void) | null = null;
let isOpen = false;
let currentTab: 'upcoming' | 'history' = 'upcoming';

/** Initialize the outreach schedule UI */
export function initializeOutreachScheduleUI(): void {
  cleanupOrphanedElements();
  injectStyles();
  log.debug('Outreach schedule UI initialized');
}

function cleanupOrphanedElements(): void {
  document.querySelectorAll('.outreach-schedule-overlay').forEach((el) => el.remove());
  document.querySelectorAll('.outreach-schedule-styles').forEach((el) => el.remove());
}

function injectStyles(): void {
  if (document.querySelector('.outreach-schedule-styles')) return;

  const style = document.createElement('style');
  style.className = 'outreach-schedule-styles';
  style.textContent =
    getOutreachShellStyles(OUTREACH_CSS_TOKENS) +
    EMPTY_SUBTEXT_RULE +
    getOutreachItemsStyles(OUTREACH_CSS_TOKENS);
  document.head.appendChild(style);
}

function addPreviewStyles(): void {
  if (document.querySelector('.outreach-preview-styles')) return;

  const style = document.createElement('style');
  style.className = 'outreach-preview-styles';
  style.textContent = getOutreachPreviewStyles(OUTREACH_CSS_TOKENS);
  document.head.appendChild(style);
}

/**
 * Open the outreach schedule modal
 */
export async function openOutreachSchedule(): Promise<void> {
  if (isOpen) return;

  initializeOutreachScheduleUI();
  createModal();

  await loadData();

  requestAnimationFrame(() => {
    modalContainer?.classList.add('open');
  });

  isOpen = true;
  log.info('Opened outreach schedule');
}

/**
 * Close the outreach schedule modal
 */
export function closeOutreachSchedule(): void {
  if (!isOpen || !modalContainer) return;
  releaseEscape?.();
  modalContainer.classList.remove('open');

  trackedTimeout(() => {
    modalContainer?.remove();
    modalContainer = null;
  }, DURATION.NORMAL);

  isOpen = false;
  log.info('Closed outreach schedule');
}

function createModal(): void {
  modalContainer = document.createElement('div');
  modalContainer.className = 'outreach-schedule-overlay';
  modalContainer.innerHTML = renderOutreachModalMarkup();

  modalContainer
    .querySelector('.outreach-schedule-backdrop')
    ?.addEventListener('click', closeOutreachSchedule);
  modalContainer
    .querySelector('.outreach-schedule-close')
    ?.addEventListener('click', closeOutreachSchedule);

  modalContainer.querySelectorAll('.outreach-schedule-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const tabId = (tab as HTMLElement).dataset.tab as 'upcoming' | 'history';
      switchTab(tabId);
    });
  });

  // One Escape closes one dialog: the top one, not every dialog stacked under it
  if (modalContainer) {
    releaseEscape = closeOnEscape(modalContainer, () => isOpen, closeOutreachSchedule);
  }

  document.body.appendChild(modalContainer);
}

function switchTab(tab: 'upcoming' | 'history'): void {
  currentTab = tab;

  modalContainer?.querySelectorAll('.outreach-schedule-tab').forEach((tabEl) => {
    tabEl.classList.toggle('active', (tabEl as HTMLElement).dataset.tab === tab);
  });

  void loadData();
}

async function loadData(): Promise<void> {
  const root = modalContainer;
  const content = root?.querySelector('.outreach-schedule-content');
  if (!root || !content) return;
  const tab = currentTab;
  const retry = (): void => void loadData();

  setPanelState(root, 'loading');
  content.innerHTML = `<div class="outreach-schedule-loading">${t('common.loading')}</div>`;

  if (tab === 'history') {
    const history = await fetchOutreachHistory();
    if (currentTab === tab) showHistory(root, content, history, HISTORY_LOOK, retry);
    return;
  }
  const upcoming = await fetchUpcomingOutreach();
  if (currentTab !== tab) return;
  if (upcoming.kind !== 'ok') return showLoadProblem(root, content, upcoming.kind, retry);
  setPanelState(root, upcoming.data.length > 0 ? 'ready' : 'empty');
  renderUpcomingList(content, upcoming.data, handleAction);
}

async function fetchUpcomingOutreach(): Promise<Loaded<ScheduledOutreach[]>> {
  const response = await apiGet('/api/outreach/upcoming', undefined, PANEL_READ_OPTIONS);
  return toLoaded(response, (data) => {
    const upcoming = (data as { upcoming?: unknown } | undefined)?.upcoming;
    if (!Array.isArray(upcoming)) return null;
    // Only the known fields, priority checked against its values (upcoming-outreach-item.ts)
    return upcoming.map(toUpcomingOutreachItem);
  });
}

async function handleAction(action: string, item: ScheduledOutreach): Promise<void> {
  log.info({ action, outreachId: item.id }, 'Outreach action triggered');

  const overlayHost = {
    ensurePreviewStyles: addPreviewStyles,
    trackedTimeout,
    onReload: loadData,
  };

  switch (action) {
    case 'preview':
      showOutreachPreview(item, overlayHost);
      break;
    case 'reschedule':
      showOutreachReschedule(item, overlayHost);
      break;
    case 'cancel':
      await cancelOutreach(item);
      break;
  }
}

/** Cancels only after a yes; says "cancelled" only when the server did (upcoming-outreach-actions.ts). */
async function cancelOutreach(item: ScheduledOutreach): Promise<void> {
  if (!confirm(t('outreachSchedule.confirmCancel'))) return;
  await cancelUpcomingItem(item);
  await loadData();
}

export const outreachSchedule = {
  open: openOutreachSchedule,
  close: closeOutreachSchedule,
  isOpen: () => isOpen,
};
