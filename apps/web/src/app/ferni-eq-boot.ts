/**
 * Lazy bootstrap for the Ferni EQ, humanization bridge, proactive outreach,
 * team insights, and visual systems stack.
 *
 * Loaded via dynamic import from `app.ts` after first paint so none of these
 * subsystems sit in the initial entry chunk, while sharing static imports with
 * `data-message-handlers.ts` cleanly (zero ineffective dynamic imports).
 *
 * @module app/ferni-eq-boot
 */

import { initFerniEQ, disposeFerniEQ } from '../ui/better-than-human.ui.js';
import {
  initHumanizationBridge,
  disposeHumanizationBridge,
} from '../services/humanization-bridge.service.js';
import {
  initProactiveOutreachUI,
  disposeProactiveOutreachUI,
} from '../ui/proactive-outreach.ui.js';
import { initTeamInsightsUI, disposeTeamInsightsUI, teamInsightsUI } from '../ui/team-insights.ui.js';
import {
  handleMomentTrigger,
  setEmotionalState,
  destroyTranscendentSystems,
} from '../systems/index.js';
import { startPerPersonStreams } from './per-person-streams.js';
import { initVisualSystems } from './visual-systems.js';
import { disposeVoiceEvents } from '../services/voice-events.service.js';
import type { SpeakerId } from '../types/persona.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('FerniEQBoot');

export { handleMomentTrigger, destroyTranscendentSystems };

export function bootFerniEQStack(activePersonaId: SpeakerId): () => void {
  initFerniEQ();
  initHumanizationBridge();
  initProactiveOutreachUI();
  initTeamInsightsUI();
  initVisualSystems(activePersonaId);
  startPerPersonStreams().catch((error: unknown) =>
    log.warn('Per-person streams did not start', error)
  );

  // Bridge handoff.service events to transcendent systems without static coupling
  const onHandoffMoment = (event: Event): void => {
    const moment = (event as CustomEvent<{ moment?: string }>).detail?.moment;
    if (moment === 'recognition' || moment === 'handoff') {
      handleMomentTrigger(moment);
    }
  };
  const onHandoffEmotion = (event: Event): void => {
    const emotion = (event as CustomEvent<{ emotion?: string }>).detail?.emotion;
    if (emotion === 'anticipation') {
      setEmotionalState(emotion);
    }
  };
  window.addEventListener('ferni:handoff-moment', onHandoffMoment);
  window.addEventListener('ferni:handoff-emotion', onHandoffEmotion);

  return () => {
    window.removeEventListener('ferni:handoff-moment', onHandoffMoment);
    window.removeEventListener('ferni:handoff-emotion', onHandoffEmotion);
    disposeFerniEQ();
    disposeHumanizationBridge();
    disposeProactiveOutreachUI();
    disposeTeamInsightsUI();
    void import('../services/cross-team-notifications.service.js')
      .then((m) => m.disposeCrossTeamNotifications())
      .catch((error: unknown) => log.debug('Cross-team notifications dispose skipped', error));
    disposeVoiceEvents();
    destroyTranscendentSystems();
  };
}

export function toggleTeamInsights(): void {
  teamInsightsUI.toggle();
}
