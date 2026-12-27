/**
 * Memory Lane UI - Thin facade orchestrating modal lifecycle, reactions,
 * and delegating data store, DOM rendering, and styles to ./memory-lane/.
 *
 * @module ui/memory-lane
 */

import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { requestAttention } from '../services/attention-queue.js';
import { getAuthState } from '../services/firebase-auth.service.js';
import { apiGet, apiPatch } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';
import {
  applyReactionToCache,
  createMemoryLaneCache,
  getLastCheckDate,
  loadMemoriesForTab,
  saveLastCheckDate,
} from './memory-lane/data-store.js';
import { ICONS } from './memory-lane/icons.js';
import {
  buildMemoryLaneModal,
  mountAnniversaryNotification,
} from './memory-lane/modal-shell.js';
import {
  renderMemoryList,
  renderOnThisDay,
  renderTimeline,
} from './memory-lane/render-views.js';
import { getMemoryLaneCardStyles } from './memory-lane/styles-cards.js';
import { getMemoryLaneModalStyles } from './memory-lane/styles-modal.js';
import type {
  Memory,
  MemoryLaneCssTokens,
  OnThisDayResponse,
  TabId,
} from './memory-lane/types.js';
import { toast } from './whisper.ui.js';

const log = createLogger('MemoryLane');

const MEMORY_LANE_CSS_TOKENS: MemoryLaneCssTokens = {
  backdropBg: `background: rgba(44, 37, 32, 0.4);`,
  vBgElevated: 'var(--color-background-elevated, #FFFDFB)',
  vShadow2xl: 'var(--shadow-2xl, 0 25px 50px -12px rgba(0, 0, 0, 0.25))',
  vAccent: 'var(--color-accent, #3D5A45)',
  vTextPrimary: 'var(--color-text-primary, #2C2520)',
  vTextSecondary: 'var(--color-text-secondary, #a89b8c)',
  vBgSubtle05: 'var(--color-bg-subtle, rgba(0, 0, 0, 0.05))',
  vBorderSubtle08: 'var(--color-border-subtle, rgba(0, 0, 0, 0.08))',
  vTextMuted: 'var(--color-text-muted, #9a8a82)',
  vBgSubtle02: 'var(--color-bg-subtle, rgba(0, 0, 0, 0.02))',
  vBorderSubtle10: 'var(--color-border-subtle, rgba(0, 0, 0, 0.1))',
  vBgHover: 'var(--color-bg-hover, rgba(0, 0, 0, 0.05))',
  vAccentSubtle: 'var(--color-accent-subtle, rgba(61, 90, 69, 0.1))',
  vError: 'var(--color-semantic-error, #dc2626)',
  vJoyful: 'var(--color-memory-joyful, rgba(196, 162, 101, 0.08))',
  vMeaningful: 'var(--color-memory-meaningful, rgba(61, 90, 69, 0.08))',
  vProud: 'var(--color-memory-proud, rgba(196, 162, 101, 0.1))',
  vTender: 'var(--color-memory-tender, rgba(196, 133, 106, 0.08))',
  vFunny: 'var(--color-memory-funny, rgba(184, 149, 106, 0.08))',
  vHopeful: 'var(--color-memory-hopeful, rgba(74, 103, 65, 0.08))',
  vGrowth: 'var(--color-memory-growth, rgba(74, 103, 65, 0.1))',
  vGrateful: 'var(--color-memory-grateful, rgba(168, 133, 98, 0.08))',
  vMilestone: 'var(--color-memory-milestone, rgba(196, 162, 101, 0.1))',
  vBittersweet: 'var(--color-memory-bittersweet, rgba(112, 96, 90, 0.08))',
  vShadowXl: 'var(--shadow-xl, 0 20px 40px -12px rgba(0, 0, 0, 0.2))',
  vAccentSoft: 'var(--color-accent-soft, rgba(61, 90, 69, 0.1))',
  imp: '!important',
};

let isInitialized = false;
let styleElement: HTMLStyleElement | null = null;
let modalElement: HTMLElement | null = null;
let isModalOpen = false;
let currentTab: TabId = 'highlights';
let cache = createMemoryLaneCache();
let hasCheckedToday = false;

export function initMemoryLaneUI(): void {
  if (isInitialized) return;

  injectStyles();
  void checkForTodayMemories();

  isInitialized = true;
  log.info('Memory Lane UI initialized');
}

async function checkForTodayMemories(): Promise<void> {
  if (hasCheckedToday) return;

  const lastCheck = getLastCheckDate();
  const today = new Date().toDateString();
  if (lastCheck === today) {
    hasCheckedToday = true;
    return;
  }

  hasCheckedToday = true;
  saveLastCheckDate(today);

  if (!getAuthState().isAuthenticated) return;

  try {
    const response = await apiGet<OnThisDayResponse>('/api/memories/on-this-day');
    if (response.ok && response.data?.memories?.length) {
      cache.onThisDay = response.data.memories;
      const firstMemory = cache.onThisDay[0];
      if (firstMemory) {
        requestAttention('memory-lane', () =>
          showAnniversaryNotification(firstMemory, cache.onThisDay.length)
        );
      }
    }
  } catch (err) {
    log.debug('Could not fetch on-this-day memories', { error: String(err) });
  }
}

function showAnniversaryNotification(memory: Memory, totalCount: number): void {
  if (isModalOpen) return;

  mountAnniversaryNotification(memory, totalCount, () => {
    currentTab = 'on-this-day';
    void openMemoryLane();
  });

  log.info({ yearAgo: memory.yearAgo, totalCount }, 'Showed anniversary notification');
}

export async function openMemoryLane(): Promise<void> {
  if (isModalOpen) return;

  isModalOpen = true;
  modalElement = buildMemoryLaneModal(currentTab, closeMemoryLane, (tabId) => {
    void switchTab(tabId);
  });

  await loadMemoriesForTab(cache, currentTab, (m, meta) => log.warn(m, meta));
  renderTabContent();

  requestAnimationFrame(() => {
    modalElement?.classList.add('memory-lane-modal--open');
  });
}

export function closeMemoryLane(): void {
  if (!isModalOpen || !modalElement) return;

  isModalOpen = false;
  modalElement.classList.remove('memory-lane-modal--open');

  setTimeout(() => {
    modalElement?.remove();
    modalElement = null;
  }, DURATION.SLOW);
}

async function switchTab(tabId: TabId): Promise<void> {
  if (tabId === currentTab) return;

  currentTab = tabId;

  const tabs = modalElement?.querySelectorAll('.memory-lane-modal__tab');
  tabs?.forEach((tab) => {
    const isActive = tab.getAttribute('data-tab') === tabId;
    tab.classList.toggle('memory-lane-modal__tab--active', isActive);
    tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  const content = document.getElementById('memory-lane-content');
  if (content) {
    content.innerHTML = `<div class="memory-lane-loading">${t('memoryLane.loadingShort')}</div>`;
  }

  await loadMemoriesForTab(cache, tabId, (m, meta) => log.warn(m, meta));
  renderTabContent();
}

function renderTabContent(): void {
  const content = document.getElementById('memory-lane-content');
  if (!content) return;

  content.innerHTML = '';
  const callbacks = {
    onClose: closeMemoryLane,
    onReaction: (id: string, reaction: 'loved' | 'dismissed', btn: HTMLButtonElement) => {
      void handleReaction(id, reaction, btn);
    },
  };

  if (currentTab === 'highlights') {
    renderMemoryList(content, cache.highlights, cache.failedTab, callbacks);
  } else if (currentTab === 'on-this-day') {
    renderOnThisDay(content, cache.onThisDay, cache.failedTab, callbacks);
  } else {
    renderTimeline(content, cache.timeline, cache.failedTab, callbacks);
  }
}

async function handleReaction(
  memoryId: string,
  reaction: 'loved' | 'dismissed',
  button: HTMLButtonElement
): Promise<void> {
  try {
    const response = await apiPatch(`/api/memories/${memoryId}/reaction`, { reaction });

    if (response.ok) {
      if (reaction === 'loved') {
        button.classList.add('memory-lane-card__reaction--active');
        button.innerHTML = ICONS.heartFilled;
        toast.success(t('memoryLane.toastLoved'));
      } else {
        const card = button.closest('.memory-lane-card');
        if (card) {
          card.classList.add('memory-lane-card--dismissed');
          setTimeout(() => card.remove(), DURATION.SLOW);
        }
        toast.info(t('memoryLane.toastDismissed'));
      }

      applyReactionToCache(cache, memoryId, reaction);
    }
  } catch (err) {
    log.warn('Failed to record reaction', { error: String(err), memoryId, reaction });
    toast.error(t('memoryLane.toastError'));
  }
}

function injectStyles(): void {
  if (styleElement) return;

  styleElement = document.createElement('style');
  styleElement.id = 'memory-lane-styles';
  styleElement.textContent =
    getMemoryLaneModalStyles(MEMORY_LANE_CSS_TOKENS) +
    getMemoryLaneCardStyles(MEMORY_LANE_CSS_TOKENS);
  document.head.appendChild(styleElement);
}

export function disposeMemoryLaneUI(): void {
  closeMemoryLane();

  if (styleElement) {
    styleElement.remove();
    styleElement = null;
  }

  cache = createMemoryLaneCache();
  hasCheckedToday = false;
  isInitialized = false;

  log.debug('Memory Lane UI disposed');
}

export const memoryLaneUI = {
  init: initMemoryLaneUI,
  dispose: disposeMemoryLaneUI,
  open: openMemoryLane,
  close: closeMemoryLane,
};
