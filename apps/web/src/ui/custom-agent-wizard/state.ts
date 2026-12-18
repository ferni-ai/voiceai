/**
 * Custom Agent Wizard Shared State & Constants
 *
 * @module custom-agent-wizard/state
 */

import type { AgentDraft, CustomAgentType } from '../../services/custom-agent.service.js';

export const WIZARD_STEPS = [
  { id: 'type', titleKey: 'customAgentWizard.steps.chooseType' },
  { id: 'info', titleKey: 'customAgentWizard.steps.basicInfo' },
  { id: 'voice', titleKey: 'customAgentWizard.steps.voice' },
  { id: 'personality', titleKey: 'customAgentWizard.steps.personality' },
  { id: 'memories', titleKey: 'customAgentWizard.steps.memories' },
] as const;

/**
 * Options for opening the wizard
 */
export interface WizardOptions {
  /** Resume from saved draft if available */
  resumeDraft?: boolean;
  /** Pre-select an agent type and skip type selection step */
  preselectedType?: CustomAgentType;
}

export interface WizardRuntimeState {
  wizardModal: HTMLElement | null;
  currentStep: number;
  draft: AgentDraft;
  mediaRecorder: MediaRecorder | null;
  audioChunks: Blob[];
  recordedAudioBlob: Blob | null;
  isRecording: boolean;
  createdAgentId: string | null;
}

export const wizardState: WizardRuntimeState = {
  wizardModal: null,
  currentStep: 0,
  draft: { step: 0, updatedAt: new Date().toISOString() },
  mediaRecorder: null,
  audioChunks: [],
  recordedAudioBlob: null,
  isRecording: false,
  createdAgentId: null,
};
