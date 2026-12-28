/**
 * Household Management UI
 *
 * Thin facade orchestrating household modal lifecycle, view routing,
 * facade-owned CSS literal tokens, and verbatim styles via ./household-manager/.
 *
 * @module @ferni/household-manager
 */

import { DURATION } from '../config/animation-constants.js';
import {
  handleAddMember,
  handleCreateHousehold,
  handleRemoveMember,
  handleSettingChange,
  loadHousehold,
} from './household-manager/actions.js';
import { householdLog, householdState, trackedTimeout } from './household-manager/state.js';
import { getHouseholdControlStyles } from './household-manager/styles-controls.js';
import { getHouseholdFormStyles } from './household-manager/styles-forms.js';
import { getHouseholdModalStyles } from './household-manager/styles-modal.js';
import type {
  Household,
  HouseholdCssTokens,
  HouseholdManagerCallbacks,
  HouseholdMember,
} from './household-manager/types.js';
import { renderConfirmRemove, renderCreateForm } from './household-manager/views-dialogs.js';
import {
  buildLoadingHtml,
  buildModalShellHtml,
  renderMainView,
  type HouseholdViewHandlers,
} from './household-manager/views-main.js';

export type { Household, HouseholdManagerCallbacks, HouseholdMember };

const HOUSEHOLD_CSS_TOKENS: HouseholdCssTokens = {
  backdropBg: 'rgba(44, 37, 32, 0.75)',
  bgElevatedUpper: 'var(--color-bg-elevated, #FFFDFB)',
  bgElevatedLower: 'var(--color-background-elevated, #fffdfb)',
  borderSubtleModal: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  borderSubtleLow: 'var(--color-border-subtle, rgba(112, 96, 90, 0.1))',
  borderSubtleMid: 'var(--color-border-subtle, rgba(112, 96, 90, 0.15))',
  borderMedium: 'var(--color-border-medium, rgba(112, 96, 90, 0.15))',
  textPrimary: 'var(--color-text-primary, #2c2520)',
  textSecondary: 'var(--color-text-secondary, #a89b8c)',
  textMuted: 'var(--color-text-muted, #a89a94)',
  bgSubtleLow: 'var(--color-background-subtle, rgba(112, 96, 90, 0.03))',
  bgSubtleMid: 'var(--color-background-subtle, rgba(112, 96, 90, 0.05))',
  bgHoverLow: 'var(--color-background-hover, rgba(112, 96, 90, 0.06))',
  bgHoverMid: 'var(--color-background-hover, rgba(112, 96, 90, 0.1))',
  personaPrimary: 'var(--persona-primary, var(--color-ferni, #4a6741))',
  personaSecondary: 'var(--persona-secondary, var(--color-ferni-dark, #3d5a35))',
  semanticError: 'var(--color-semantic-error, #b5453a)',
  semanticErrorHover: 'var(--color-semantic-error, #9a3a30)',
  semanticErrorGlow: 'var(--color-semantic-error-glow, rgba(181, 69, 58, 0.1))',
  shadowModal: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  shadowFocusCreate: '0 0 0 3px var(--persona-glow, rgba(74, 103, 65, 0.15))',
  shadowFocusAdd: '0 0 0 3px var(--persona-glow, rgba(74, 103, 65, 0.1))',
  shadowFocusToggle: '0 0 0 3px var(--persona-glow, rgba(74, 103, 65, 0.2))',
  shadowToggleThumb: 'var(--shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.1))',
  durSpin: '1s',
  fsXs: '11px',
  fsHint: '12px',
  fsSm: '13px',
  fsSub: '14px',
  fsMd: '15px',
  fsInput: '16px',
  fsLg: '18px',
  fsTitleSm: '20px',
  fsTitleLg: '24px',
};

const EYEBROW_STYLE = `  .household-modal__header {
    padding: var(--space-6, 24px) var(--space-6, 24px) var(--space-4, 16px);
    border-bottom: 1px solid ${HOUSEHOLD_CSS_TOKENS.borderSubtleLow};
  }
  
  .household-modal__eyebrow {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--persona-text);
    margin-bottom: var(--space-1, 4px);
  }`;

function getHouseholdStyles(): string {
  return (
    getHouseholdModalStyles(HOUSEHOLD_CSS_TOKENS, EYEBROW_STYLE) +
    getHouseholdFormStyles(HOUSEHOLD_CSS_TOKENS) +
    getHouseholdControlStyles(HOUSEHOLD_CSS_TOKENS)
  );
}

const viewHandlers: HouseholdViewHandlers = {
  renderContent,
  onCreateHousehold: () => handleCreateHousehold(renderContent),
  onAddMember: () => handleAddMember(renderContent),
  onRemoveMember: (userId) => handleRemoveMember(userId, renderContent),
  onSettingChange: handleSettingChange,
};

function renderContent(): void {
  const content = document.getElementById('household-content');
  if (!content) return;

  if (householdState.isLoading) {
    content.innerHTML = buildLoadingHtml();
    return;
  }

  switch (householdState.currentView) {
    case 'create':
      renderCreateForm(content, viewHandlers);
      break;
    case 'confirm-remove':
      renderConfirmRemove(content, viewHandlers);
      break;
    default:
      renderMainView(content, viewHandlers);
  }
}

function createModal(): void {
  const modal = document.createElement('div');
  modal.className = 'household-modal-overlay';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-labelledby', 'household-title');
  modal.setAttribute('aria-modal', 'true');
  modal.innerHTML = buildModalShellHtml();

  modal.querySelector('.household-modal-backdrop')?.addEventListener('click', hideHouseholdManager);
  modal.querySelector('.household-modal__close')?.addEventListener('click', hideHouseholdManager);
  modal.querySelector('[data-action="close"]')?.addEventListener('click', hideHouseholdManager);

  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideHouseholdManager();
  });

  document.body.appendChild(modal);
  householdState.modal = modal;
}

/**
 * Initialize the household manager.
 * Call once during app startup.
 */
export function initHouseholdManager(): void {
  cleanupHouseholdManager();

  const styleEl = document.createElement('style');
  styleEl.id = 'household-manager-styles';
  styleEl.textContent = getHouseholdStyles();
  document.head.appendChild(styleEl);

  householdLog.debug('Household manager initialized');
}

/**
 * Cleanup the household manager.
 */
export function cleanupHouseholdManager(): void {
  document.getElementById('household-manager-styles')?.remove();
  document.querySelector('.household-modal-overlay')?.remove();
  householdState.modal = null;
  householdState.household = null;
  householdState.currentView = 'main';
  householdState.memberToRemove = null;
}

/**
 * Show the household manager modal.
 */
export async function showHouseholdManager(options?: HouseholdManagerCallbacks): Promise<void> {
  householdState.callbacks = options ?? {};
  householdState.currentView = 'main';

  if (!householdState.modal) {
    createModal();
  }

  requestAnimationFrame(() => {
    householdState.modal?.classList.add('visible');
    document.body.style.overflow = 'hidden';
  });

  await loadHousehold(renderContent);
}

/**
 * Hide the household manager modal.
 */
export function hideHouseholdManager(): void {
  householdState.modal?.classList.remove('visible');
  document.body.style.overflow = '';

  trackedTimeout(() => {
    householdState.currentView = 'main';
    householdState.memberToRemove = null;
  }, DURATION.SLOW);
}

export const householdManager = {
  init: initHouseholdManager,
  cleanup: cleanupHouseholdManager,
  show: showHouseholdManager,
  hide: hideHouseholdManager,
};

export default householdManager;
