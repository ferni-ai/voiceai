/**
 * Custom Agent Editor UI
 *
 * Thin facade orchestrating the custom agent editor modal while delegating
 * shell rendering, tab views, actions, and verbatim styles to
 * ./custom-agent-editor/.
 *
 * @module custom-agent-editor.ui
 */

import { DURATION, EASING, safeAnimate } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { getCustomAgent } from '../services/custom-agent.service.js';
import { createLogger } from '../utils/logger.js';
import { attachEditorTabListeners, handleEditorClick } from './custom-agent-editor/actions.js';
import { buildEditorModalHtml, updateEditorHeader } from './custom-agent-editor/modal-shell.js';
import { getEditorControlStyles } from './custom-agent-editor/styles-controls.js';
import { getEditorLayoutStyles } from './custom-agent-editor/styles-layout.js';
import { getEditorSectionStyles } from './custom-agent-editor/styles-sections.js';
import { renderMemoriesTab, renderVoiceTab } from './custom-agent-editor/tabs-media.js';
import { renderInfoTab, renderPersonalityTab } from './custom-agent-editor/tabs-render.js';
import type { EditorCssTokens, EditorState } from './custom-agent-editor/types.js';
import { soundUI } from './sound.ui.js';

const log = createLogger('AgentEditor');

const EDITOR_CSS_TOKENS: EditorCssTokens = {
  c1: 'rgba(44, 37, 32, 0.75)',
  c2: 'var(--color-bg-elevated, #FFFDFB)',
  c3: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  c4: 'var(--persona-tint, rgba(74, 103, 65, 0.2))',
  c5: 'var(--color-warning, #f59e0b)',
  c6: 'var(--color-accent, #4a6741)',
  c7: 'var(--color-ferni, #4a6741)',
  c8: 'var(--color-error, #ef4444)',
  c9: 'var(--color-nayan-tint, rgba(138, 122, 106, 0.2))',
  c10: 'var(--color-nayan, #8a7a6a)',
  c11: 'var(--color-maya-tint, rgba(166, 122, 106, 0.2))',
  c12: 'var(--color-maya, #a67a6a)',
  c13: 'var(--color-alex-tint, rgba(90, 107, 138, 0.2))',
  c14: 'var(--color-alex, #5a6b8a)',
  c15: 'var(--color-error-tint, rgba(239, 68, 68, 0.1))',
  c16: 'rgba(255, 255, 255, 0.3)',
  s1: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  s2: '0 0 0 3px var(--color-utility-focus-ring-subtle)',
  s3: '0 2px 4px rgba(0, 0, 0, 0.2)',
  d1: '0.8s',
  f1: '1.1rem',
  f2: '1.25rem',
  f3: '0.85rem',
  f4: '0.75rem',
  f5: '0.9rem',
  f6: '1rem',
  f7: '0.8rem',
  f8: '0.95rem',
  f9: '0.7rem',
  f10: '0.65rem',
};

const state: EditorState = {
  modal: null,
  currentAgent: null,
  activeTab: 'info',
  hasUnsavedChanges: false,
};

function ensureStylesExist(): void {
  if (document.getElementById('agent-editor-styles')) return;

  const styles = document.createElement('style');
  styles.id = 'agent-editor-styles';
  styles.textContent = `${getEditorLayoutStyles(EDITOR_CSS_TOKENS)}\n${getEditorControlStyles(EDITOR_CSS_TOKENS)}\n${getEditorSectionStyles(EDITOR_CSS_TOKENS)}`;
  document.head.appendChild(styles);
}

function handleKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    void closeAgentEditor();
  }
}

function renderTab(): void {
  const content = state.modal?.querySelector('#editor-content');
  if (!content || !state.currentAgent) return;

  state.modal?.querySelectorAll('.editor-tab').forEach((tab) => {
    const isActive = tab.getAttribute('data-tab') === state.activeTab;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', String(isActive));
  });

  switch (state.activeTab) {
    case 'info':
      content.innerHTML = renderInfoTab(state.currentAgent);
      break;
    case 'personality':
      content.innerHTML = renderPersonalityTab(state.currentAgent);
      break;
    case 'voice':
      content.innerHTML = renderVoiceTab(
        state.currentAgent,
        () => state.activeTab === 'voice' && renderTab()
      );
      break;
    case 'memories':
      content.innerHTML = renderMemoriesTab(state.currentAgent);
      break;
  }

  attachEditorTabListeners(state);

  safeAnimate(
    content,
    [
      { opacity: 0, transform: 'translateY(10px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ],
    { duration: DURATION.NORMAL, easing: EASING.STANDARD }
  );
}

function ensureModalExists(): HTMLElement {
  if (state.modal) return state.modal;

  document.querySelectorAll('.agent-editor-overlay').forEach((el) => el.remove());

  state.modal = document.createElement('div');
  state.modal.className = 'agent-editor-overlay';
  state.modal.innerHTML = buildEditorModalHtml();

  state.modal.addEventListener('click', (e) =>
    handleEditorClick(e, {
      state,
      renderTab,
      closeEditor: closeAgentEditor,
    })
  );
  document.addEventListener('keydown', handleKeydown);

  document.body.appendChild(state.modal);
  return state.modal;
}

/** Opens the editor for a specific agent */
export async function openAgentEditor(agentId: string): Promise<void> {
  ensureStylesExist();
  const modal = ensureModalExists();

  try {
    const agent = await getCustomAgent(agentId);
    if (!agent) {
      const { toast } = await import('./whisper.ui.js');
      toast.error(t('toasts.agentNotFound'));
      return;
    }

    state.currentAgent = agent;
    state.activeTab = 'info';
    state.hasUnsavedChanges = false;

    updateEditorHeader(state.modal, state.currentAgent);
    renderTab();

    modal.classList.add('open');
    document.body.style.overflow = 'hidden';

    soundUI.play('switch');
    log.info('Agent editor opened:', agentId);
  } catch (err) {
    log.error('Failed to open agent editor:', err);
    const { toast } = await import('./whisper.ui.js');
    toast.error("Couldn't load agent");
  }
}

/** Closes the editor */
export async function closeAgentEditor(): Promise<void> {
  if (!state.modal) return;

  if (state.hasUnsavedChanges) {
    const { confirm } = await import('./confirm-modal.ui.js');
    const discard = await confirm({
      title: t('customAgentEditor.discardChangesTitle'),
      message: t('customAgentEditor.discardChangesMessage'),
      confirmText: 'Discard',
      cancelText: 'Keep Editing',
      icon: 'warning',
    });
    if (!discard) return;
  }

  state.modal.classList.remove('open');
  document.body.style.overflow = '';

  setTimeout(() => {
    state.currentAgent = null;
    state.hasUnsavedChanges = false;
  }, DURATION.NORMAL);

  soundUI.play('switch');
}
