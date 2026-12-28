/**
 * Practice Experience Shared State
 *
 * Holds active practice flow state, DOM container ref, breathing timer handle,
 * and module logger.
 *
 * @module practice-experience/state
 */

import { createLogger } from '../../utils/logger.js';
import type { PracticeState } from './types.js';

export const practiceLog = createLogger('PracticeExperience');

export const practiceState: PracticeState = {
  isOpen: false,
  currentPractice: null,
  currentStepIndex: 0,
  steps: [],
  userResponses: new Map(),
  chatMessages: [],
  isThinking: false,
  isBreathing: false,
  breathPhase: 'rest',
};

export interface PracticeDomRefs {
  container: HTMLElement | null;
  breathingInterval: number | null;
}

export const practiceRefs: PracticeDomRefs = {
  container: null,
  breathingInterval: null,
};
