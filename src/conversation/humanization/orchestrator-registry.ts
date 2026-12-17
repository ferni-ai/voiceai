/**
 * Humanization Orchestrator Registry
 *
 * Leaf singleton registry for session-scoped HumanizationOrchestrator instances.
 * Split from index.ts so voice-agent-integration submodules can look up and reset
 * orchestrators without importing the parent barrel.
 *
 * @module @ferni/humanization/orchestrator-registry
 */

import type { HumanizationOrchestrator, HumanizationOrchestratorConfig } from './index.js';
import { resetSelfCorrectionEngine } from './self-correction.js';
import { resetDisfluencyEngine } from './disfluency-injection.js';
import { resetPhoneticMirroringEngine } from './phonetic-mirroring.js';
import { resetCatchingYourselfEngine } from './catching-yourself.js';
import { resetVocalFatigueEngine } from './vocal-fatigue.js';
import { resetSessionDynamicsEngine } from './session-dynamics.js';
import { resetComfortProgressionEngine } from './comfort-progression.js';
import { resetVoicePrintEngine } from './voice-print.js';
import { resetAmbientAwarenessEngine } from './ambient-awareness.js';
import { resetEmotionalLeadingEngine } from './emotional-leading.js';
import { resetBreathingSyncEngine } from './breathing-sync.js';
import { resetVoicePatternEngine } from './voice-pattern-learning.js';
import { resetRapportScorer } from '../rapport/index.js';

type OrchestratorFactory = (
  sessionId: string,
  config?: Partial<HumanizationOrchestratorConfig>,
  userId?: string
) => HumanizationOrchestrator;

let orchestratorFactory: OrchestratorFactory | null = null;
const orchestrators = new Map<string, HumanizationOrchestrator>();

/** Registered once by humanization/index.ts at module load. */
export function registerHumanizationOrchestratorFactory(factory: OrchestratorFactory): void {
  orchestratorFactory = factory;
}

/**
 * Get or create a humanization orchestrator for a session
 */
export function getHumanizationOrchestrator(
  sessionId: string,
  config?: Partial<HumanizationOrchestratorConfig>,
  userId?: string
): HumanizationOrchestrator {
  if (!orchestrators.has(sessionId)) {
    if (!orchestratorFactory) {
      throw new Error(
        'HumanizationOrchestrator factory not registered; import conversation/humanization/index.js first'
      );
    }
    orchestrators.set(sessionId, orchestratorFactory(sessionId, config, userId));
  }
  return orchestrators.get(sessionId)!;
}

/**
 * Reset humanization for a session
 */
export function resetHumanization(sessionId: string, userId?: string): void {
  const orchestrator = orchestrators.get(sessionId);
  if (orchestrator) {
    orchestrator.reset();
    orchestrators.delete(sessionId);
  }

  resetSelfCorrectionEngine(sessionId);
  resetDisfluencyEngine(sessionId);
  resetPhoneticMirroringEngine(sessionId);
  resetCatchingYourselfEngine(sessionId);
  resetVocalFatigueEngine(sessionId);
  resetSessionDynamicsEngine(sessionId);
  resetComfortProgressionEngine(sessionId);
  if (userId) {
    resetVoicePrintEngine(userId);
  }
  resetAmbientAwarenessEngine(sessionId);
  resetEmotionalLeadingEngine(sessionId);
  resetBreathingSyncEngine(sessionId);
  resetVoicePatternEngine(sessionId);
  resetRapportScorer(sessionId);
}

/**
 * Reset all humanization instances
 */
export function resetAllHumanization(): void {
  for (const orchestrator of orchestrators.values()) {
    orchestrator.reset();
  }
  orchestrators.clear();
}
