/**
 * Custom Agent Wizard Validation & Submission
 *
 * @module custom-agent-wizard/submit
 */

import { t } from '../../i18n/index.js';
import {
  addMemory,
  clearAgentDraft,
  createCustomAgent,
  createVoiceClone,
  dispatchCustomAgentEvent,
  updateCustomAgent,
  uploadVoiceSample,
} from '../../services/custom-agent.service.js';
import { createLogger } from '../../utils/logger.js';
import { soundUI } from '../sound.ui.js';
import { effectiveVoiceOption } from '../voice-clone-entry.js';
import { WIZARD_STEPS, wizardState } from './state.js';

const log = createLogger('CustomAgentWizard');

async function showValidationError(message: string): Promise<void> {
  const { toast } = await import('../whisper.ui.js');
  toast.warning(message);
  soundUI.play('click');
}

export function validateCurrentStep(): boolean {
  const currentWizardStep = WIZARD_STEPS[wizardState.currentStep];
  if (!currentWizardStep) return false;
  const { draft } = wizardState;

  switch (currentWizardStep.id) {
    case 'type':
      if (!draft.type) {
        void showValidationError(t('customAgentWizard.validation.type'));
        return false;
      }
      break;
    case 'info':
      if (!draft.name?.trim()) {
        void showValidationError(t('customAgentWizard.validation.name'));
        return false;
      }
      if (!draft.description?.trim()) {
        void showValidationError(t('customAgentWizard.validation.description'));
        return false;
      }
      break;
  }

  return true;
}

export async function createAgent(onClose: () => void): Promise<void> {
  const { toast } = await import('../whisper.ui.js');
  const { draft, wizardModal, recordedAudioBlob } = wizardState;

  try {
    const nextBtn = wizardModal?.querySelector('[data-action="next"]') as HTMLButtonElement | null;
    if (nextBtn) {
      nextBtn.disabled = true;
      nextBtn.innerHTML = `
        <span class="spinner"></span>
        ${t('common.processing')}
      `;
    }

    const agent = await createCustomAgent({
      name: draft.name!,
      displayName: draft.displayName,
      description: draft.description!,
      type: draft.type!,
      icon: draft.icon,
    });

    wizardState.createdAgentId = agent.id;

    if (effectiveVoiceOption(draft.voiceOption) === 'clone' && recordedAudioBlob) {
      const { audioUrl } = await uploadVoiceSample(agent.id, recordedAudioBlob);
      await createVoiceClone(agent.id, audioUrl, draft.displayName || draft.name!);
    } else if (draft.voiceOption === 'library' && draft.selectedVoiceId) {
      const { selectPreMadeVoice } = await import('../../services/custom-agent.service.js');
      await selectPreMadeVoice(agent.id, draft.selectedVoiceId);
    }

    if (draft.personality) {
      await updateCustomAgent(agent.id, {
        personality: {
          warmth: draft.personality.warmth ?? 0.5,
          humorLevel: draft.personality.humorLevel ?? 0.3,
          directness: draft.personality.directness ?? 0.5,
          energy: draft.personality.energy ?? 0.5,
          formality: 0.5,
          traits: draft.personality.traits || [],
          values: [],
          cognitiveProfile: draft.personality.cognitiveProfile || 'balanced',
          responsePatterns: {},
        },
      });
    }

    if (draft.memories?.length) {
      for (const memory of draft.memories) {
        await addMemory(agent.id, memory);
      }
    }

    clearAgentDraft();
    toast.success(t('toasts.agentCreated', { name: draft.displayName || draft.name || '' }));
    soundUI.play('success');
    dispatchCustomAgentEvent('custom-agent:created', { agentId: agent.id });
    onClose();
  } catch (error) {
    log.error('Failed to create agent:', error);
    toast.error(t('toasts.somethingWentWrong'));

    const nextBtn = wizardModal?.querySelector('[data-action="next"]') as HTMLButtonElement | null;
    if (nextBtn) {
      nextBtn.disabled = false;
      nextBtn.innerHTML = `
        ${t('accessibility.createAgent')}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
      `;
    }
  }
}
