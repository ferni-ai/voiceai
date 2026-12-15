/**
 * Dev Panel Voice, Effects, Ferni EQ, Diagnostics & Simulation Event Bindings
 */

import type { VoiceEmotion } from '@design-system/tokens';
import { circadianManager, type CircadianPeriod } from '../../../services/circadian-manager.js';
import type { RelationshipStage } from '../../../services/relationship-stage.service.js';
import { warmthManager } from '../../../services/warmth-manager.js';
import { appState } from '../../../state/app.state.js';
import { ferni } from '../../better-than-human.ui.js';
import { getCurrentWeather, type WeatherType } from '../../weather-effects.ui.js';
import {
  openModal,
  triggerConnectionState,
  triggerMessage,
  triggerSound,
  triggerToast,
} from '../handlers/diagnostics.js';
import { triggerDramatic, triggerRingEffect } from '../handlers/dramatic-effects.js';
import {
  triggerEmotion,
  triggerFlashEmotion,
  triggerReaction,
  triggerRippleEffect,
} from '../handlers/emotion-effects.js';
import {
  handleStateAction,
  setTimeOverride,
  toggleA11ySetting,
  triggerEasterEgg,
} from '../handlers/environment-easter.js';
import {
  handleStorageAction,
  setLatencySimulation,
  setNetworkSimulation,
} from '../handlers/network-storage.js';
import { handleOutreachAction as handleOutreachActionImpl } from '../handlers/outreach.js';
import {
  toggleAmbientEffect,
  toggleWeatherEffect,
  triggerLoadingState,
  triggerStreakCelebration,
  triggerWaveformState,
} from '../handlers/simulation.js';
import {
  triggerCelebration,
  triggerGreeting,
  triggerThinking,
  triggerVoiceMode,
} from '../handlers/voice-effects.js';
import { log } from '../state.js';

function bindDatasetClick(
  container: HTMLElement,
  selector: string,
  datasetKey: string,
  handler: (value: string) => void
): void {
  container.querySelectorAll(selector).forEach((btn) => {
    btn.addEventListener('click', () => {
      const value = (btn as HTMLElement).dataset[datasetKey];
      if (value) handler(value);
    });
  });
}

export function bindEffectsPanelEvents(
  container: HTMLElement,
  onTriggerWrapUp: (sentiment: string) => void
): void {
  bindDatasetClick(container, '[data-mode]', 'mode', triggerVoiceMode);
  bindDatasetClick(container, '[data-greeting]', 'greeting', triggerGreeting);
  bindDatasetClick(container, '[data-celebration]', 'celebration', triggerCelebration);
  bindDatasetClick(container, '[data-thinking]', 'thinking', triggerThinking);
  bindDatasetClick(container, '[data-wrap-up]', 'wrapUp', onTriggerWrapUp);
  bindDatasetClick(container, '[data-dramatic]', 'dramatic', triggerDramatic);
  bindDatasetClick(container, '[data-ring]', 'ring', triggerRingEffect);
  bindDatasetClick(container, '[data-ripple]', 'ripple', triggerRippleEffect);

  bindFerniEQEvents(container);

  bindDatasetClick(container, '[data-connection]', 'connection', triggerConnectionState);
  bindDatasetClick(container, '[data-sound]', 'sound', triggerSound);
  bindDatasetClick(container, '[data-message]', 'message', triggerMessage);
  bindDatasetClick(container, '[data-toast]', 'toast', triggerToast);
  bindDatasetClick(container, '[data-modal]', 'modal', openModal);
  bindDatasetClick(container, '[data-time]', 'time', setTimeOverride);
  bindDatasetClick(container, '[data-a11y]', 'a11y', toggleA11ySetting);
  bindDatasetClick(container, '[data-easter]', 'easter', triggerEasterEgg);
  bindDatasetClick(container, '[data-state]', 'state', handleStateAction);
  bindDatasetClick(container, '[data-waveform]', 'waveform', triggerWaveformState);
  bindDatasetClick(container, '[data-loading]', 'loading', triggerLoadingState);

  container.querySelectorAll('[data-streak]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const raw = (btn as HTMLElement).dataset.streak;
      if (raw) triggerStreakCelebration(parseInt(raw, 10));
    });
  });

  bindDatasetClick(container, '[data-network]', 'network', setNetworkSimulation);

  container.querySelectorAll('[data-latency]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const raw = (btn as HTMLElement).dataset.latency;
      if (raw) setLatencySimulation(parseInt(raw, 10));
    });
  });

  bindDatasetClick(container, '[data-storage]', 'storage', handleStorageAction);
  bindDatasetClick(container, '[data-ambient]', 'ambient', toggleAmbientEffect);

  bindEnvironmentEvents(container);

  bindDatasetClick(container, '[data-emotion]', 'emotion', (v) =>
    triggerEmotion(v as VoiceEmotion)
  );
  bindDatasetClick(container, '[data-reaction]', 'reaction', triggerReaction);
  bindDatasetClick(container, '[data-flash]', 'flash', (v) =>
    triggerFlashEmotion(v as VoiceEmotion)
  );

  container.querySelectorAll('.dev-expression-btn--outreach[data-outreach]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const outreach = (btn as HTMLElement).dataset.outreach;
      if (outreach) {
        const getUserId = () => appState.getState().deviceId || 'dev-user';
        void handleOutreachActionImpl(outreach, getUserId);
      }
    });
  });
}

function bindFerniEQEvents(container: HTMLElement): void {
  container.querySelectorAll('[data-micro]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const micro = (btn as HTMLElement).dataset.micro as Parameters<
        typeof ferni.playMicroExpression
      >[0];
      ferni.playMicroExpression(micro);
      log.debug('Micro-expression triggered:', micro);
    });
  });

  container.querySelectorAll('[data-listen]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const listen = (btn as HTMLElement).dataset.listen;
      switch (listen) {
        case 'micro-nod':
          ferni.onUserSpeechPause(500);
          break;
        case 'subtle-nod':
          ferni.onUserSpeechPause(900);
          break;
        case 'visible-nod':
          ferni.startActiveListening();
          ferni.onUserSpeechPause(1200);
          break;
        case 'lean':
          ferni.startActiveListening();
          ferni.onUserSpeechPause(1000);
          break;
      }
      log.debug('Active listening triggered:', listen);
    });
  });

  container.querySelectorAll('[data-concern]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const concern = (btn as HTMLElement).dataset.concern as 'mild' | 'moderate' | 'significant';
      const mockTriggers = {
        mild: { voiceStrain: 0.6 },
        moderate: { voiceStrain: 0.7, transcript: "I can't handle this" },
        significant: {
          voiceStrain: 0.8,
          transcript: "Nothing ever works, what's the point",
          voiceBreaking: true,
        },
      };
      ferni.analyzeConcern(mockTriggers[concern]);
      log.debug('Concern response triggered:', concern);
    });
  });

  container.querySelectorAll('[data-breath]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const breath = (btn as HTMLElement).dataset.breath;
      switch (breath) {
        case 'slow':
          ferni.setBreathSyncEnabled(true);
          ferni.detectUserBreathRate([600, 650, 620, 580, 640]);
          ferni.syncBreathing();
          break;
        case 'normal':
          ferni.setBreathSyncEnabled(true);
          ferni.detectUserBreathRate([400, 420, 380, 410, 390]);
          ferni.syncBreathing();
          break;
        case 'fast':
          ferni.setBreathSyncEnabled(true);
          ferni.detectUserBreathRate([300, 280, 320, 290, 310]);
          ferni.syncBreathing();
          break;
        case 'off':
          ferni.setBreathSyncEnabled(false);
          break;
      }
      log.debug('Breath sync triggered:', breath);
    });
  });
}

function bindEnvironmentEvents(container: HTMLElement): void {
  container.querySelectorAll('[data-weather]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const weather = (btn as HTMLElement).dataset.weather as WeatherType | 'moment';
      toggleWeatherEffect(weather);
      container.querySelectorAll('[data-weather]').forEach((b) => {
        const w = (b as HTMLElement).dataset.weather;
        if (w !== 'moment') {
          b.classList.toggle('active', w === getCurrentWeather());
        }
      });
    });
  });

  container.querySelectorAll('[data-circadian]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const period = (btn as HTMLElement).dataset.circadian;
      if (period === 'auto') {
        circadianManager.clearOverride();
      } else if (period) {
        circadianManager.setOverride(period as CircadianPeriod);
      }
      container.querySelectorAll('[data-circadian]').forEach((b) => {
        const p = (b as HTMLElement).dataset.circadian;
        if (p === 'auto') {
          b.classList.toggle('active', !circadianManager.hasOverride());
        } else {
          b.classList.toggle('active', p === circadianManager.getCurrentPeriod());
        }
      });
      log.info({ period }, 'Circadian period changed via dev panel');
    });
  });

  container.querySelectorAll('[data-warmth]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const stage = (btn as HTMLElement).dataset.warmth;
      if (stage === 'celebrate') {
        warmthManager.triggerWarmthCelebration();
        log.info('Warmth celebration triggered via dev panel');
      } else if (stage) {
        warmthManager.applyTheme(stage as RelationshipStage);
        container.querySelectorAll('[data-warmth]').forEach((b) => {
          const s = (b as HTMLElement).dataset.warmth;
          if (s !== 'celebrate') {
            b.classList.toggle('active', s === stage);
          }
        });
        log.info({ stage }, 'Warmth stage changed via dev panel');
      }
    });
  });
}
