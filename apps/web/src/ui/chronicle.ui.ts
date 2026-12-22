/**
 * The Chronicle - Immersive Journal Experience
 *
 * Thin facade orchestrating the Chronicle dialog and delegating data loading,
 * views, actions, and verbatim styles to ./chronicle/.
 *
 * @module ui/chronicle
 */

import { t } from '../i18n/index.js';
import { createLogger } from '../utils/logger.js';
import * as entriesUi from './chronicle-entries.ui.js';
import {
  bindChronicleOverlayEvents,
  renderChronicleChatMessages,
} from './chronicle/actions.js';
import { getConversationWelcome, getJournalPrompts, loadChronicleData } from './chronicle/data.js';
import { getChronicleBaseStyles } from './chronicle/styles-base.js';
import { getChronicleCaptureStyles } from './chronicle/styles-capture.js';
import { getChronicleConverseStyles } from './chronicle/styles-converse.js';
import { getChronicleSectionStyles } from './chronicle/styles-sections.js';
import type {
  ChronicleCssTokens,
  ChronicleState,
  OpenChronicleOptions,
} from './chronicle/types.js';
import {
  buildChronicleEmptyHtml,
  buildChronicleLoadErrorHtml,
  buildChronicleOverlayHtml,
  buildChronicleReadyHtml,
} from './chronicle/views.js';
import { soundUI } from './sound.ui.js';

export type { OpenChronicleOptions };

const log = createLogger('ChronicleUI');

const CHRONICLE_CSS_TOKENS: ChronicleCssTokens = {
  cBackdrop: 'var(--color-utility-backdrop, rgba(20, 16, 14, 0.85))',
  cBgElevated: 'var(--color-background-elevated, #fffdfb)',
  cBorder06: 'var(--color-border-subtle, rgba(0,0,0,0.06))',
  cBorder08: 'var(--color-border-subtle, rgba(0,0,0,0.08))',
  cBorder10: 'var(--color-border-subtle, rgba(0,0,0,0.1))',
  cSubtle02: 'var(--color-background-subtle, rgba(0,0,0,0.02))',
  cSubtle04: 'var(--color-background-subtle, rgba(0,0,0,0.04))',
  cBorderSubtle04: 'var(--color-border-subtle, rgba(0,0,0,0.04))',
  cAccent: 'var(--color-accent, #3d5a45)',
  cAccent05: 'var(--color-accent-subtle, rgba(61, 90, 69, 0.05))',
  cAccent08: 'var(--color-accent-subtle, rgba(61, 90, 69, 0.08))',
  cAccent10: 'var(--color-accent-subtle, rgba(61, 90, 69, 0.1))',
  cFerni: 'var(--persona-ferni, #4a6741)',
  cTextPrimary: 'var(--color-text-primary, #2c2520)',
  cTextSecondary: 'var(--color-text-secondary, #5a4a42)',
  cTextMuted: 'var(--color-text-muted, #9a8c7f)',
  shSaveHover: '0 4px 12px rgba(61, 90, 69, 0.3)',
  eSpring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  d0: '0s',
  d02: '0.2s',
  d03: '0.3s',
  d04: '0.4s',
  d08: '0.8s',
  d14: '1.4s',
  fs07: '0.7rem',
  fs075: '0.75rem',
  fs08: '0.8rem',
  fs085: '0.85rem',
  fs09: '0.9rem',
  fs095: '0.95rem',
  fs1: '1rem',
  fs11: '1.1rem',
  fs125: '1.25rem',
  fs15: '1.5rem',
};

const state: ChronicleState = {
  isOpen: false,
  isLoading: false,
  data: null,
  activeSection: null,
  textEntry: '',
  chatMessages: [],
  isThinking: false,
  agentId: null,
};

let container: HTMLElement | null = null;

function injectStyles(): void {
  if (document.getElementById('chronicle-styles')) return;
  const styleEl = document.createElement('style');
  styleEl.id = 'chronicle-styles';
  styleEl.textContent = `${getChronicleBaseStyles(CHRONICLE_CSS_TOKENS)}\n${getChronicleSectionStyles(CHRONICLE_CSS_TOKENS)}\n${getChronicleCaptureStyles(CHRONICLE_CSS_TOKENS)}\n${getChronicleConverseStyles(CHRONICLE_CSS_TOKENS)}`;
  document.head.appendChild(styleEl);
}

function createContainer(): HTMLElement {
  document.querySelectorAll('.chronicle-overlay').forEach((el) => el.remove());

  const overlay = document.createElement('div');
  overlay.className = 'chronicle-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', t('chronicle.dialogLabel'));
  overlay.innerHTML = buildChronicleOverlayHtml();
  document.body.appendChild(overlay);

  bindChronicleOverlayEvents(overlay, state, {
    onClose: close,
    onClosePanel: closePanel,
    onSaved: () => {
      closePanel('capture');
      void refreshData();
    },
  });

  return overlay;
}

function setupContentListeners(): void {
  if (!container) return;
  container.querySelector('#action-capture')?.addEventListener('click', () => openPanel('capture'));
  container
    .querySelector('#action-converse')
    ?.addEventListener('click', () => openPanel('converse'));
}

function render(): void {
  if (!container || !state.data) return;
  const content = container.querySelector('#chronicle-content');
  if (!content) return;

  const { greeting, insights, entries, loadError } = state.data;
  content.removeAttribute('aria-busy');
  content.setAttribute('data-state', loadError ? 'error' : entries.length ? 'ready' : 'empty');

  if (loadError) {
    content.innerHTML = buildChronicleLoadErrorHtml(loadError);
    content.querySelector('#chronicle-retry')?.addEventListener('click', () => void refreshData());
    return;
  }

  if (entries.length === 0) {
    content.innerHTML = buildChronicleEmptyHtml(greeting);
    setupContentListeners();
    return;
  }

  content.innerHTML = buildChronicleReadyHtml(insights);
  const list = content.querySelector('#chronicle-entries');
  if (list) entriesUi.mountEntries(list, entries, render);
  setupContentListeners();
}

function openPanel(panel: 'capture' | 'converse', initialPrompt?: string): void {
  if (!container) return;
  state.activeSection = panel;

  if (panel === 'capture') {
    const prompts = getJournalPrompts(state.data?.timeContext ?? 'evening');
    const prompt =
      initialPrompt?.trim() || prompts[Math.floor(Math.random() * prompts.length)] || '';
    const promptEl = container.querySelector('#capture-prompt');
    if (promptEl) promptEl.textContent = prompt;

    const textarea = container.querySelector<HTMLTextAreaElement>('#capture-textarea');
    if (textarea) {
      textarea.value = '';
      state.textEntry = '';
    }
    container.querySelector('#chronicle-capture-panel')?.classList.add('active');
    setTimeout(() => textarea?.focus(), 300);
  } else if (panel === 'converse') {
    state.chatMessages = [
      {
        id: 'welcome',
        role: 'past-self',
        content: getConversationWelcome(state.data),
        timestamp: new Date(),
      },
    ];
    renderChronicleChatMessages(container, state);
    container.querySelector('#chronicle-converse-panel')?.classList.add('active');
    const input = container.querySelector<HTMLTextAreaElement>('#converse-input');
    setTimeout(() => input?.focus(), 300);
  }

  soundUI.play('click');
}

function closePanel(panel: 'capture' | 'converse'): void {
  if (!container) return;
  state.activeSection = null;
  if (panel === 'capture') {
    container.querySelector('#chronicle-capture-panel')?.classList.remove('active');
  } else if (panel === 'converse') {
    container.querySelector('#chronicle-converse-panel')?.classList.remove('active');
    state.chatMessages = [];
  }
  soundUI.play('click');
}

async function refreshData(): Promise<void> {
  state.isLoading = true;
  state.data = await loadChronicleData();
  state.isLoading = false;
  render();
}

export function openChronicle(agentId?: string, options?: OpenChronicleOptions): void {
  log.info('Opening Chronicle', {
    agentId: agentId || 'ferni',
    hasPrompt: Boolean(options?.initialPrompt),
  });

  injectStyles();
  container = createContainer();
  state.agentId = agentId || 'ferni';
  state.isOpen = true;
  state.isLoading = true;
  state.activeSection = null;
  state.textEntry = '';
  state.chatMessages = [];

  requestAnimationFrame(() => container?.classList.add('open'));
  if (options?.initialPrompt) openPanel('capture', options.initialPrompt);

  void loadChronicleData().then((data) => {
    state.data = data;
    state.isLoading = false;
    render();
  });

  soundUI.play('switch');
}

export function close(): void {
  if (!state.isOpen) return;
  container?.classList.remove('open');
  setTimeout(() => {
    container?.remove();
    container = null;
    state.isOpen = false;
    state.data = null;
    state.activeSection = null;
  }, 400);
  log.info('Chronicle closed');
}

export function isChronicleOpen(): boolean {
  return state.isOpen;
}

export function setChronicleAgentId(agentId: string): void {
  state.agentId = agentId;
}

let chronicleInstance: {
  open: typeof openChronicle;
  close: typeof close;
  isOpen: typeof isChronicleOpen;
} | null = null;

export function getChronicleUI() {
  chronicleInstance ??= { open: openChronicle, close, isOpen: isChronicleOpen };
  return chronicleInstance;
}
