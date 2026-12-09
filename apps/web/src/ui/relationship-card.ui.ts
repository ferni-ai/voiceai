/**
 * Relationship Card UI
 *
 * "Better Than Human" unified relationship view.
 * Everything about a person in one place: timeline, gifts, events, notes.
 *
 * @module ui/relationship-card
 */

import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { closeOnEscape } from '../utils/accessibility.js';
import { createLogger } from '../utils/logger.js';
import {
  handleAddAction,
  handlePhotoUpload,
  handleQuickAction,
  type RelationshipCardActionContext,
} from './relationship-card/actions.js';
import { loadRelationshipData } from './relationship-card/data.js';
import { renderHeader, renderNotices, renderTabs } from './relationship-card/render-header.js';
import { renderTabContent } from './relationship-card/render-tabs.js';
import { injectRelationshipCardStyles } from './relationship-card/styles-entry.js';
import type { RelationshipCardState, RelationshipCardTab } from './relationship-card/types.js';

export type {
  CalendarEvent,
  FerniNotice,
  Gift,
  ImportantDate,
  RelationshipPerson,
  SharedCalendarContext,
  TimelineItem,
  TimelineItemType,
} from './relationship-card/types.js';

const log = createLogger('RelationshipCard');

let state: RelationshipCardState = {
  person: null,
  activeTab: 'overview',
  timeline: [],
  gifts: [],
  events: [],
  sharedCalendar: null,
  notices: [],
  isLoading: false,
  isLoadingSection: false,
};

let cardContainer: HTMLElement | null = null;
let releaseEscape: (() => void) | null = null;
let onCloseCallback: (() => void) | null = null;

function createActionContext(): RelationshipCardActionContext {
  return {
    state,
    reload: (contactId: string) => loadRelationshipData(contactId, state, render),
    setTab: (tab: RelationshipCardTab) => {
      state.activeTab = tab;
      render();
    },
    render,
    close: closeRelationshipCard,
  };
}

function render(): void {
  if (!cardContainer || !state.person) return;

  const card = cardContainer.querySelector('.relationship-card');
  if (!card) return;

  card.innerHTML = `
    ${renderHeader(state)}
    ${renderNotices(state)}
    ${renderTabs(state)}
    <div class="rc-content">
      ${renderTabContent(state)}
    </div>
  `;

  bindEvents();
}

function bindEvents(): void {
  if (!cardContainer) return;

  const actionCtx = createActionContext();

  cardContainer.querySelector('.rc-close')?.addEventListener('click', closeRelationshipCard);
  cardContainer
    .querySelector('.relationship-card-backdrop')
    ?.addEventListener('click', closeRelationshipCard);

  cardContainer.querySelectorAll('.rc-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const tabId = tab.getAttribute('data-tab') as RelationshipCardTab | null;
      if (tabId) {
        state.activeTab = tabId;
        render();
      }
    });
  });

  cardContainer.querySelectorAll('.rc-quick-action').forEach((btn) => {
    btn.addEventListener('click', () => {
      handleQuickAction(btn.getAttribute('data-action'), actionCtx);
    });
  });

  cardContainer.querySelectorAll('.rc-add-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      handleAddAction(btn.getAttribute('data-action'), actionCtx);
    });
  });

  const avatarInput = cardContainer.querySelector('#rc-avatar-input') as HTMLInputElement | null;
  if (avatarInput) {
    avatarInput.addEventListener('change', async () => {
      if (avatarInput.files?.[0] && state.person) {
        await handlePhotoUpload(avatarInput.files[0], actionCtx);
      }
    });
  }

  const el = cardContainer;
  if (el) {
    releaseEscape = closeOnEscape(el, () => el.classList.contains('open'), closeRelationshipCard);
  }
}

export async function openRelationshipCard(
  contactId: string,
  options?: { onClose?: () => void }
): Promise<void> {
  closeRelationshipCard();
  injectRelationshipCardStyles();

  onCloseCallback = options?.onClose || null;

  state = {
    person: null,
    activeTab: 'overview',
    timeline: [],
    gifts: [],
    events: [],
    sharedCalendar: null,
    notices: [],
    isLoading: true,
    isLoadingSection: false,
  };

  cardContainer = document.createElement('div');
  cardContainer.className = 'relationship-card-overlay';
  cardContainer.innerHTML = `
    <div class="relationship-card-backdrop"></div>
    <div class="relationship-card" role="dialog" aria-modal="true">
      <div class="rc-loading">${t('relationshipCard.loading')}</div>
    </div>
  `;
  document.body.appendChild(cardContainer);

  requestAnimationFrame(() => {
    cardContainer?.classList.add('open');
  });

  await loadRelationshipData(contactId, state, render);

  log.info({ contactId }, 'Opened relationship card');
}

export function closeRelationshipCard(): void {
  if (!cardContainer) return;

  releaseEscape?.();

  cardContainer.classList.remove('open');

  setTimeout(() => {
    cardContainer?.remove();
    cardContainer = null;

    if (onCloseCallback) {
      onCloseCallback();
      onCloseCallback = null;
    }
  }, DURATION.NORMAL);

  log.info('Closed relationship card');
}

export const relationshipCard = {
  open: openRelationshipCard,
  close: closeRelationshipCard,
};

export default relationshipCard;
