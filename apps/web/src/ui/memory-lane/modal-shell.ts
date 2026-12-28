/**
 * Modal shell, tabs, and anniversary notification DOM builders for Memory Lane UI.
 *
 * @module ui/memory-lane/modal-shell
 */

import { DURATION } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { ICONS } from './icons.js';
import type { Memory, TabId } from './types.js';

export function buildMemoryLaneTabs(
  currentTab: TabId,
  onSelectTab: (tabId: TabId) => void
): HTMLElement {
  const tabsContainer = document.createElement('div');
  tabsContainer.className = 'memory-lane-modal__tabs';
  tabsContainer.setAttribute('role', 'tablist');

  const tabs: Array<{ id: TabId; label: string }> = [
    { id: 'highlights', label: t('memoryLane.tabHighlights') },
    { id: 'on-this-day', label: t('memoryLane.tabOnThisDay') },
    { id: 'timeline', label: t('memoryLane.tabTimeline') },
  ];

  for (const tab of tabs) {
    const tabBtn = document.createElement('button');
    tabBtn.className = 'memory-lane-modal__tab';
    tabBtn.setAttribute('role', 'tab');
    tabBtn.setAttribute('aria-selected', tab.id === currentTab ? 'true' : 'false');
    tabBtn.setAttribute('data-tab', tab.id);
    tabBtn.textContent = tab.label;

    if (tab.id === currentTab) {
      tabBtn.classList.add('memory-lane-modal__tab--active');
    }

    tabBtn.addEventListener('click', () => onSelectTab(tab.id));
    tabsContainer.appendChild(tabBtn);
  }

  return tabsContainer;
}

export function buildMemoryLaneModal(
  currentTab: TabId,
  onClose: () => void,
  onSelectTab: (tabId: TabId) => void
): HTMLElement {
  document.querySelectorAll('.memory-lane-modal').forEach((el) => el.remove());

  const modalElement = document.createElement('div');
  modalElement.className = 'memory-lane-modal';
  modalElement.setAttribute('role', 'dialog');
  modalElement.setAttribute('aria-label', 'Memory Lane');
  modalElement.setAttribute('aria-modal', 'true');

  const backdrop = document.createElement('div');
  backdrop.className = 'memory-lane-modal__backdrop';
  backdrop.addEventListener('click', onClose);

  const card = document.createElement('div');
  card.className = 'memory-lane-modal__card';

  const header = document.createElement('header');
  header.className = 'memory-lane-modal__header';

  const headerText = document.createElement('div');
  const eyebrow = document.createElement('span');
  eyebrow.className = 'memory-lane-modal__eyebrow';
  eyebrow.textContent = t('memoryLane.eyebrow');

  const title = document.createElement('h2');
  title.className = 'memory-lane-modal__title';
  title.textContent = t('memoryLane.title');

  headerText.appendChild(eyebrow);
  headerText.appendChild(title);

  const closeBtn = document.createElement('button');
  closeBtn.className = 'memory-lane-modal__close';
  closeBtn.setAttribute('aria-label', t('memoryLane.closeLabel'));
  closeBtn.innerHTML = ICONS.close;
  closeBtn.addEventListener('click', onClose);

  header.appendChild(headerText);
  header.appendChild(closeBtn);

  const tabs = buildMemoryLaneTabs(currentTab, onSelectTab);

  const content = document.createElement('div');
  content.className = 'memory-lane-modal__content';
  content.id = 'memory-lane-content';

  const loading = document.createElement('div');
  loading.className = 'memory-lane-loading';
  loading.textContent = t('memoryLane.loading');
  content.appendChild(loading);

  card.appendChild(header);
  card.appendChild(tabs);
  card.appendChild(content);

  modalElement.appendChild(backdrop);
  modalElement.appendChild(card);

  document.body.appendChild(modalElement);

  const handleEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
      document.removeEventListener('keydown', handleEscape);
    }
  };
  document.addEventListener('keydown', handleEscape);

  return modalElement;
}

export function mountAnniversaryNotification(
  memory: Memory,
  totalCount: number,
  onOpenOnThisDay: () => void
): void {
  const notification = document.createElement('div');
  notification.className = 'memory-lane-anniversary-notification';
  notification.setAttribute('role', 'button');
  notification.setAttribute('tabindex', '0');
  notification.setAttribute('aria-label', 'View memory from this day');

  const yearsText = memory.yearAgo === 1 ? 'year' : 'years';
  const moreText = totalCount > 1 ? ` and ${totalCount - 1} more` : '';

  const previewContent =
    memory.content.length > 80 ? memory.content.slice(0, 77) + '...' : memory.content;

  notification.innerHTML = `
    <div class="anniversary-notification-icon">
      ${ICONS.heart}
    </div>
    <div class="anniversary-notification-content">
      <div class="anniversary-notification-title">
        ${memory.yearAgo} ${yearsText} ago today${moreText}
      </div>
      <div class="anniversary-notification-preview">
        "${previewContent}"
      </div>
    </div>
    <div class="anniversary-notification-action">
      View →
    </div>
  `;

  const handleClick = () => {
    notification.remove();
    onOpenOnThisDay();
  };

  notification.addEventListener('click', handleClick);
  notification.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleClick();
    }
  });

  document.body.appendChild(notification);

  requestAnimationFrame(() => {
    notification.classList.add('visible');
  });

  setTimeout(() => {
    notification.classList.remove('visible');
    setTimeout(() => notification.remove(), DURATION.SLOW);
  }, 8000);
}
