/**
 * Marketplace Creations Tab Action Handlers
 *
 * Event handlers for creating, editing, deleting, and launching custom agents.
 *
 * @module marketplace/creations-actions
 */

import { DURATION } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { deleteCustomAgent } from '../../services/custom-agent.service.js';
import { createLogger } from '../../utils/logger.js';
import { confirmDelete } from '../confirm-modal.ui.js';
import { openAgentEditor } from '../custom-agent-editor.ui.js';
import { openCustomAgentWizard } from '../custom-agent-wizard.ui.js';
import { soundUI } from '../sound.ui.js';
import { openVoiceCloneRecorderWhenOn } from '../voice-clone-entry.js';
import { toast } from '../whisper.ui.js';
import { trackedTimeout } from './runtime-state.js';

const log = createLogger('Marketplace');

export interface CreationsActionCallbacks {
  closeMarketplace: () => void;
  refreshContent: () => Promise<void>;
}

async function openSubView(
  e: Event,
  label: string,
  errorKey: string,
  opener: (agentId: string) => Promise<void>
): Promise<void> {
  e.preventDefault();
  e.stopPropagation();

  const btn = e.currentTarget as HTMLButtonElement;
  const agentId = btn.dataset.agentId;
  if (!agentId) return;

  try {
    await opener(agentId);
  } catch (err) {
    log.error(`Failed to open ${label}:`, err);
    toast.error(t(errorKey));
  }
}

type ActionBinder = [string, string, string, (id: string) => Promise<void>];

const CREATIONS_ACTION_BINDERS: ActionBinder[] = [
  [
    'open-journal',
    'journal',
    'toasts.couldNotOpenJournal',
    async (id) => (await import('../voice-journal/index.js')).openVoiceJournal(id),
  ],
  [
    'open-profile',
    'profile',
    'toasts.couldNotOpenProfile',
    async (id) => (await import('../digital-twin-profile.ui.js')).openTwinProfile(id),
  ],
  [
    'talk-to-twin',
    'Talk to Twin',
    'toasts.couldNotStartConversation',
    async (id) => (await import('../talk-to-twin.ui.js')).openTalkToTwin(id),
  ],
  [
    'open-stories',
    'Legacy Stories',
    'toasts.couldNotOpenStories',
    async (id) => (await import('../legacy-stories.ui.js')).openLegacyStories(id),
  ],
  [
    'record-voice',
    'Voice Recorder',
    'toasts.couldNotOpenVoiceRecorder',
    async (id) => {
      await openVoiceCloneRecorderWhenOn(id);
    },
  ],
  [
    'talk-to-legacy',
    'agent conversation',
    'toasts.couldNotStartConversation',
    async (id) => (await import('../talk-to-twin.ui.js')).openTalkToTwin(id),
  ],
  [
    'open-teachings',
    'Mentor Teachings',
    'toasts.couldNotOpenTeachings',
    async (id) => (await import('../mentor-teachings.ui.js')).openMentorTeachings(id),
  ],
  [
    'talk-to-mentor',
    'agent conversation',
    'toasts.couldNotStartConversation',
    async (id) => (await import('../talk-to-twin.ui.js')).openTalkToTwin(id),
  ],
  [
    'open-character',
    'Character Sheet',
    'toasts.couldNotOpenCharacter',
    async (id) => (await import('../character-sheet.ui.js')).openCharacterSheet(id),
  ],
  [
    'start-roleplay',
    'Roleplay Mode',
    'toasts.couldNotStartRoleplay',
    async (id) => (await import('../roleplay-mode.ui.js')).openRoleplayMode(id),
  ],
  [
    'open-tasks',
    'Professional Tasks',
    'toasts.couldNotOpenTasks',
    async (id) => (await import('../professional-tasks.ui.js')).openProfessionalTasks(id),
  ],
  [
    'start-task-mode',
    'Task Mode',
    'toasts.couldNotStartWorkMode',
    async (id) => (await import('../task-mode.ui.js')).openTaskMode(id),
  ],
  [
    'share-legacy',
    'Legacy Share',
    'toasts.couldNotOpenSharing',
    async (id) => (await import('../legacy-share.ui.js')).openLegacyShare(id),
  ],
  [
    'start-coaching',
    'Coaching Mode',
    'toasts.couldNotStartCoaching',
    async (id) => (await import('../coaching-mode.ui.js')).openCoachingMode(id),
  ],
  [
    'talk-to-agent',
    'agent conversation',
    'toasts.couldNotStartConversation',
    async (id) => (await import('../talk-to-twin.ui.js')).openTalkToTwin(id),
  ],
];

/** Attach click and keyboard listeners for all custom agent actions in the creations grid. */
export function attachCreationsListeners(
  grid: Element,
  callbacks: CreationsActionCallbacks
): void {
  const { closeMarketplace, refreshContent } = callbacks;

  grid.querySelectorAll('[data-action="create-agent"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMarketplace();
      trackedTimeout(() => {
        openCustomAgentWizard(false);
      }, DURATION.NORMAL);
      soundUI.play('click');
    });
  });

  grid.querySelectorAll('[data-action="create-type"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const el = e.currentTarget as HTMLElement;
      const agentType = el.dataset.type as 'legacy' | 'mentor' | 'twin' | 'fictional';
      if (!agentType) {
        log.warn('No agent type found on card');
        return;
      }
      log.info(`Creating agent with preselected type: ${agentType}`);
      closeMarketplace();
      trackedTimeout(() => {
        openCustomAgentWizard({ preselectedType: agentType });
      }, DURATION.NORMAL);
      soundUI.play('click');
    });
  });

  grid.querySelectorAll('.custom-agent-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      const el = e.currentTarget as HTMLElement;
      const agentId = el.dataset.agentId;
      if (!agentId) return;
      log.debug('Custom agent card clicked:', agentId);
      closeMarketplace();
      trackedTimeout(() => {
        void openAgentEditor(agentId);
      }, DURATION.NORMAL);
      soundUI.play('click');
    });
    card.addEventListener('keydown', (e: Event) => {
      const ke = e as KeyboardEvent;
      if (ke.key === 'Enter' || ke.key === ' ') {
        ke.preventDefault();
        (card as HTMLElement).click();
      }
    });
  });

  grid.querySelectorAll('[data-action="delete-agent"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      void handleDeleteAgentClick(e, refreshContent);
    });
  });

  for (const [action, label, errorKey, opener] of CREATIONS_ACTION_BINDERS) {
    grid.querySelectorAll(`[data-action="${action}"]`).forEach((btn) => {
      btn.addEventListener('click', (e) => {
        void openSubView(e, label, errorKey, opener);
      });
    });
  }
}

async function handleDeleteAgentClick(
  e: Event,
  refreshContent: () => Promise<void>
): Promise<void> {
  e.stopPropagation();
  const btn = e.currentTarget as HTMLElement;
  const agentId = btn.dataset.agentId;
  if (!agentId) return;

  const card = btn.closest('.custom-agent-card');
  const agentName =
    card?.querySelector('.custom-agent-name')?.textContent ||
    t('marketplace.customAgent.thisAgent');

  const confirmed = await confirmDelete(agentName, {
    message: t('marketplace.customAgent.deleteWarning', { name: agentName }),
  });
  if (!confirmed) return;

  try {
    await deleteCustomAgent(agentId);
    toast.success(t('toasts.agentDeleted'));
    soundUI.play('success');
    void refreshContent();
  } catch (err) {
    log.error('Failed to delete agent:', err);
    toast.error(t('toasts.couldNotDeleteAgent'));
  }
}
