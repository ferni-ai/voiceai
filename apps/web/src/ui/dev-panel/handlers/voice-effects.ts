/**
 * Dev Panel Voice Modes, Greetings, Celebrations, Thinking & Winter Solstice Handlers
 */

import { DURATION, EASING } from '../../../config/animation-constants.js';
import { avatarFeedback } from '../../avatar-feedback.ui.js';
import { presenceUI } from '../../presence.ui.js';
import { celebrationBurst } from '../../soul.ui.js';
import { winterSolsticeMoment } from '../../winter-solstice.ui.js';
import { log, trackedTimeout } from '../state.js';
import { triggerSleepy } from './avatar-controls.js';

export function triggerVoiceMode(mode: string): void {
  switch (mode) {
    case 'start-listening':
      presenceUI.setListening(true);
      presenceUI.setVoiceEmotion('thoughtful');
      presenceUI.attentiveLean();
      log.info('Started listening mode');
      break;
    case 'stop-listening':
      presenceUI.setListening(false);
      presenceUI.setVoiceEmotion('neutral');
      log.info('Stopped listening mode');
      break;
    case 'start-speaking':
      presenceUI.setSpeaking(true);
      presenceUI.setSpeakingIntensity('emphasis');
      log.info('Started speaking mode');
      break;
    case 'stop-speaking':
      presenceUI.setSpeaking(false);
      presenceUI.setSpeakingIntensity('whisper');
      log.info('Stopped speaking mode');
      break;
    default:
      log.warn({ mode }, 'Unknown voice mode');
  }
}

export function triggerGreeting(greeting: string): void {
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');

  switch (greeting) {
    case 'morning':
      presenceUI.flashEmotion('excited', 2000);
      presenceUI.bounce();
      avatar?.animate(
        [
          { transform: 'scale(1) rotate(0deg)' },
          { transform: 'scale(1.08) rotate(-3deg)', offset: 0.3 },
          { transform: 'scale(1.05) rotate(3deg)', offset: 0.6 },
          { transform: 'scale(1) rotate(0deg)' },
        ],
        { duration: DURATION.CELEBRATION, easing: EASING.SPRING }
      );
      log.info('Morning greeting triggered');
      break;

    case 'evening':
      presenceUI.flashEmotion('calm', 2500);
      avatar?.animate(
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.03)', offset: 0.5 },
          { transform: 'scale(1)' },
        ],
        { duration: DURATION.GLACIAL, easing: EASING.EASE_IN_OUT }
      );
      presenceUI.nod();
      log.info('Evening greeting triggered');
      break;

    case 'latenight':
      presenceUI.setVoiceEmotion('calm');
      triggerSleepy();
      trackedTimeout(() => presenceUI.setVoiceEmotion('neutral'), 2000);
      log.info('Late night greeting triggered');
      break;

    case 'welcomeback':
      presenceUI.flashEmotion('happy', 2000);
      presenceUI.joy();
      trackedTimeout(() => presenceUI.bounce(), 300);
      log.info('Welcome back greeting triggered');
      break;

    default:
      log.warn({ greeting }, 'Unknown greeting type');
  }
}

export function triggerCelebration(celebration: string): void {
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');

  switch (celebration) {
    case 'streak-5':
      presenceUI.flashEmotion('excited', 2000);
      presenceUI.bounce();
      void celebrationBurst();
      log.info('5-day streak celebration triggered');
      break;

    case 'streak-30':
      presenceUI.flashEmotion('excited', 3000);
      void celebrationBurst();
      avatar?.animate(
        [
          { transform: 'scale(1) rotate(0deg)' },
          { transform: 'scale(1.15) rotate(-5deg)', offset: 0.2 },
          { transform: 'scale(1.1) rotate(5deg)', offset: 0.4 },
          { transform: 'scale(1.15) rotate(-3deg)', offset: 0.6 },
          { transform: 'scale(1.1) rotate(3deg)', offset: 0.8 },
          { transform: 'scale(1) rotate(0deg)' },
        ],
        { duration: 1200, easing: EASING.SPRING }
      );
      trackedTimeout(() => void celebrationBurst(), 400);
      log.info('30-day streak celebration triggered');
      break;

    case 'goal':
      presenceUI.flashEmotion('happy', 2000);
      presenceUI.nod();
      void celebrationBurst();
      avatarFeedback.success('Goal achieved!');
      log.info('Goal celebration triggered');
      break;

    case 'team':
      presenceUI.flashEmotion('thoughtful', 1000);
      trackedTimeout(() => {
        presenceUI.flashEmotion('excited', 2000);
        presenceUI.joy();
      }, 500);
      log.info('Team member celebration triggered');
      break;

    case 'winter-solstice':
      void triggerWinterSolstice();
      log.info('Winter Solstice cinematic experience triggered');
      break;

    default:
      avatarFeedback.success(`Celebration: ${celebration}`);
      log.info({ celebration }, 'Generic celebration triggered');
  }
}

export function triggerThinking(thinking: string): void {
  if (thinking === 'start') {
    avatarFeedback.thinking();
    presenceUI.setVoiceEmotion('thoughtful');
    presenceUI.curiousTilt();
    log.info('Started thinking mode');
  } else {
    avatarFeedback.stopThinking();
    presenceUI.flashEmotion('happy', 1000);
    presenceUI.setVoiceEmotion('neutral');
    log.info('Stopped thinking mode (with insight)');
  }
}

async function triggerWinterSolstice(): Promise<void> {
  const mockContext = {
    userName: 'Developer',
    conversationsThisYear: 42,
    daysSinceFirstChat: 180,
    relationshipStage: 'friend',
    topTopics: ['habits', 'mindfulness', 'goals', 'growth'],
    unlockedTeamMembers: ['ferni', 'maya-santos', 'peter-john'],
  };

  await winterSolsticeMoment.play(mockContext);
}
