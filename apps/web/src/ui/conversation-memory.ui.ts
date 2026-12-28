/**
 * Conversation Memory Browser UI
 *
 * Thin facade orchestrating modal lifecycle, state, and data loading while
 * delegating DOM wiring, API fetchers, tab renderers, and verbatim styles to
 * ./conversation-memory/.
 *
 * @module conversation-memory.ui
 */

import '../config/animation-constants.js';
import { trapFocus } from '../utils/accessibility.js';
import { createLogger } from '../utils/logger.js';
import { fetchContext, fetchConversations, fetchMemory } from './conversation-memory/api.js';
import { createMemoryModalElement } from './conversation-memory/modal-events.js';
import {
  buildErrorStateHtml,
  buildLoadingPanelHtml,
  buildStatsHtml,
  formatMemoryFooter,
} from './conversation-memory/render-shell.js';
import {
  renderConversationsView,
  renderRememberedView,
  renderTopicsView,
} from './conversation-memory/render-tabs.js';
import { getMemoryModalStyles } from './conversation-memory/styles-modal.js';
import { getMemoryStatesStyles } from './conversation-memory/styles-states.js';
import { getMemoryViewsStyles } from './conversation-memory/styles-views.js';
import type {
  Conversation,
  ConversationContext,
  ConversationMemory,
  ConversationMemoryCallbacks,
  ConversationTurn,
  MemoryCssTokens,
} from './conversation-memory/types.js';

export type {
  Conversation,
  ConversationContext,
  ConversationMemory,
  ConversationMemoryCallbacks,
  ConversationTurn,
};

const log = createLogger('ConversationMemory');

const MEMORY_CSS_TOKENS: MemoryCssTokens = {
  backdrop: 'rgba(44, 37, 32, 0.5)',
  bgElevated: 'var(--color-background-elevated, #fffdfb)',
  borderSubtle: 'var(--color-border-subtle, rgba(112, 96, 90, 0.1))',
  shadowDark: 'rgba(0, 0, 0, 0.25)',
  peter: 'var(--color-peter, #3a6b73)',
  textPrimary: 'var(--color-text-primary, #2c2520)',
  textSecondary: 'var(--color-text-secondary, #a89b8c)',
  bgSubtle05: 'var(--color-background-subtle, rgba(112, 96, 90, 0.05))',
  bgHover10: 'var(--color-background-hover, rgba(112, 96, 90, 0.1))',
  bgSubtle03: 'var(--color-background-subtle, rgba(112, 96, 90, 0.03))',
  borderSubtle15: 'var(--color-border-subtle, rgba(112, 96, 90, 0.15))',
  searchFocusShadow: '0 0 0 3px rgba(58, 107, 115, 0.1)',
  textMuted: 'var(--color-text-muted, #a89a94)',
  bgHover06: 'var(--color-background-hover, rgba(112, 96, 90, 0.06))',
  selectedBg: 'rgba(58, 107, 115, 0.08)',
  personaTint: 'var(--persona-tint, rgba(58, 107, 115, 0.1))',
  detailIconBg: 'rgba(74, 103, 65, 0.1)',
  skeletonBgA: 'var(--color-background-subtle, rgba(112, 96, 90, 0.08))',
  skeletonBgB: 'var(--color-background-hover, rgba(112, 96, 90, 0.12))',
  demoGradA: 'rgba(58, 107, 115, 0.1)',
  personaPrimary: 'var(--persona-primary, #4a6741)',
  personaSecondary: 'var(--persona-secondary, #3d5a35)',
  durNormal: 'var(--duration-normal, 200ms)',
  durSlow: 'var(--duration-slow, 300ms)',
  durFast: 'var(--duration-fast, 100ms)',
  durSpin: '1s',
  durShimmer: '1.5s',
  fs11: '11px',
  fs12: '12px',
  fs13: '13px',
  fs14: '14px',
  fs15: '15px',
  fs16: '16px',
  fs24: '24px',
  fs48: '48px',
};

let modal: HTMLElement | null = null;
let conversations: Conversation[] = [];
let memory: ConversationMemory | null = null;
let context: ConversationContext | null = null;
let selectedConversation: Conversation | null = null;
let callbacks: ConversationMemoryCallbacks = {};
let isLoading = false;
let hasError = false;
let errorMessage = '';
let searchQuery = '';
let focusTrapCleanup: (() => void) | null = null;
let previousActiveElement: HTMLElement | null = null;
let activeTab = 'conversations';

export function initConversationMemory(): void {
  cleanupConversationMemory();

  const styleEl = document.createElement('style');
  styleEl.id = 'conversation-memory-styles';
  styleEl.textContent =
    getMemoryModalStyles(MEMORY_CSS_TOKENS) +
    getMemoryViewsStyles(MEMORY_CSS_TOKENS) +
    getMemoryStatesStyles(MEMORY_CSS_TOKENS);
  document.head.appendChild(styleEl);

  log.debug('Conversation memory browser initialized');
}

export function cleanupConversationMemory(): void {
  document.getElementById('conversation-memory-styles')?.remove();
  document.querySelectorAll('.memory-modal-overlay').forEach((el) => el.remove());

  if (focusTrapCleanup) {
    focusTrapCleanup();
    focusTrapCleanup = null;
  }

  modal = null;
  conversations = [];
  memory = null;
  context = null;
  selectedConversation = null;
  hasError = false;
  errorMessage = '';
  activeTab = 'conversations';
}

export async function showConversationMemory(options?: ConversationMemoryCallbacks): Promise<void> {
  callbacks = options ?? {};
  previousActiveElement = document.activeElement as HTMLElement;

  if (!modal) {
    modal = createMemoryModalElement({
      onClose: hideConversationMemory,
      onSwitchTab: switchTab,
      onSearch: (query) => {
        searchQuery = query;
        renderContent(activeTab);
      },
    });
  }

  modal.classList.add('visible');
  document.body.style.overflow = 'hidden';
  focusTrapCleanup = trapFocus(modal);

  await loadData();
}

export function hideConversationMemory(): void {
  if (focusTrapCleanup) {
    focusTrapCleanup();
    focusTrapCleanup = null;
  }

  modal?.classList.remove('visible');
  document.body.style.overflow = '';

  if (previousActiveElement?.focus) {
    previousActiveElement.focus();
    previousActiveElement = null;
  }
}

async function loadData(): Promise<void> {
  isLoading = true;
  hasError = false;
  errorMessage = '';
  renderContent(activeTab);

  try {
    const [memoryData, conversationsData, contextData] = await Promise.all([
      fetchMemory(),
      fetchConversations(),
      fetchContext(),
    ]);

    memory = memoryData;
    conversations = conversationsData;
    context = contextData;
    isLoading = false;

    if (!memoryData && conversationsData.length === 0 && !contextData) {
      const userId = localStorage.getItem('ferni_user_id');
      if (!userId) {
        hasError = true;
        errorMessage = 'notLoggedIn';
      }
    }

    renderStats();
    renderContent(activeTab);
    renderFooter();
  } catch (error) {
    log.error('Failed to load memory data:', error);
    isLoading = false;
    hasError = true;
    errorMessage = 'generic';

    renderStats();
    renderContent(activeTab);
  }
}

function renderStats(): void {
  const statsEl = document.getElementById('memory-stats');
  if (!statsEl) return;
  statsEl.innerHTML = buildStatsHtml(memory, context, isLoading);
}

function renderContent(tab: string): void {
  const contentEl = document.getElementById('memory-content');
  if (!contentEl) return;

  contentEl.setAttribute('aria-labelledby', `memory-tab-${tab}`);

  if (isLoading) {
    contentEl.innerHTML = buildLoadingPanelHtml();
    return;
  }

  if (hasError) {
    contentEl.innerHTML = buildErrorStateHtml(errorMessage);
    contentEl.querySelector('.memory-error__retry')?.addEventListener('click', () => {
      void loadData();
    });
    return;
  }

  if (tab === 'conversations') {
    renderConversationsView(contentEl, conversations, searchQuery, (conv) => {
      selectedConversation = conv;
      callbacks.onConversationSelect?.(conv);
    });
  } else if (tab === 'remembered') {
    renderRememberedView(contentEl, context);
  } else if (tab === 'topics') {
    renderTopicsView(contentEl, conversations, (topic) => {
      callbacks.onTopicSelect?.(topic);
      searchQuery = topic.toLowerCase();
      (document.getElementById('memory-search-input') as HTMLInputElement).value = topic;
      switchTab('conversations');
    });
  }
}

function renderFooter(): void {
  const footerInfo = document.getElementById('memory-footer-info');
  if (!footerInfo) return;
  footerInfo.textContent = formatMemoryFooter(memory);
}

function switchTab(tabName: string): void {
  activeTab = tabName;
  modal?.querySelectorAll('.memory-tab').forEach((tab) => {
    const isActive = tab.getAttribute('data-tab') === tabName;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', String(isActive));
    tab.setAttribute('tabindex', isActive ? '0' : '-1');
  });
  renderContent(tabName);
}

export function getSelectedConversation(): Conversation | null {
  return selectedConversation;
}

export const conversationMemory = {
  init: initConversationMemory,
  cleanup: cleanupConversationMemory,
  show: showConversationMemory,
  hide: hideConversationMemory,
  getSelected: getSelectedConversation,
};

export default conversationMemory;
