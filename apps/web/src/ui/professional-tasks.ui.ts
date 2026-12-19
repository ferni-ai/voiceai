/**
 * Professional Tasks UI
 *
 * Displays and manages tasks, skills, and domain expertise for a Professional agent
 * (a specialized assistant for work tasks).
 *
 * @module professional-tasks.ui
 */

import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { getCustomAgent, type CustomAgent } from '../services/custom-agent.service.js';
import { createLogger } from '../utils/logger.js';
import { attachProfessionalTasksListeners } from './professional-tasks/actions.js';
import { renderProfessionalTasks } from './professional-tasks/render.js';
import { getProfessionalTasksCardsStyles } from './professional-tasks/styles-cards.js';
import { getProfessionalTasksShellStyles } from './professional-tasks/styles-shell.js';
import type { ProfessionalTasksCssTokens } from './professional-tasks/types.js';
import { soundUI } from './sound.ui.js';

const log = createLogger('ProfessionalTasks');

const PROFESSIONAL_TASKS_CSS_TOKENS: ProfessionalTasksCssTokens = {
  cBackdrop: 'rgba(44, 37, 32, 0.75)',
  cBgElevated: 'var(--color-bg-elevated, #FFFDFB)',
  cBorderSubtle: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  shadowModal: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  fs070: '0.7rem',
  fs080: '0.8rem',
  fs085: '0.85rem',
  fs090: '0.9rem',
  fs100: '1rem',
  fs125: '1.25rem',
};

let tasksModal: HTMLElement | null = null;
let currentAgent: CustomAgent | null = null;

function getStyles(): string {
  return (
    getProfessionalTasksShellStyles(PROFESSIONAL_TASKS_CSS_TOKENS) +
    getProfessionalTasksCardsStyles(PROFESSIONAL_TASKS_CSS_TOKENS)
  );
}

export async function openProfessionalTasks(agentId: string): Promise<void> {
  log.debug('Opening Professional Tasks for agent:', agentId);

  // Clean up any existing modal
  closeProfessionalTasks();

  // Load agent data
  currentAgent = await getCustomAgent(agentId);
  if (!currentAgent) {
    log.error('Agent not found:', agentId);
    const { toast } = await import('./whisper.ui.js');
    toast.error(t('professionalTasks.assistantNotFound'));
    return;
  }

  // Add styles
  if (!document.querySelector('#professional-tasks-styles')) {
    const styleEl = document.createElement('style');
    styleEl.id = 'professional-tasks-styles';
    styleEl.textContent = getStyles();
    document.head.appendChild(styleEl);
  }

  // Create modal
  tasksModal = document.createElement('div');
  tasksModal.innerHTML = renderProfessionalTasks(currentAgent);
  document.body.appendChild(tasksModal);

  // Animate in
  requestAnimationFrame(() => {
    const modal = tasksModal?.querySelector('.professional-tasks-modal');
    modal?.classList.add('visible');
  });

  // Attach listeners
  attachProfessionalTasksListeners(tasksModal, {
    getAgent: () => currentAgent,
    onClose: closeProfessionalTasks,
    onReload: openProfessionalTasks,
    log,
  });

  soundUI.play('open');
}

export function closeProfessionalTasks(): void {
  if (!tasksModal) return;

  const modal = tasksModal.querySelector('.professional-tasks-modal');
  modal?.classList.remove('visible');

  setTimeout(() => {
    tasksModal?.remove();
    tasksModal = null;
    currentAgent = null;
  }, DURATION.SLOW);

  soundUI.play('close');
}
