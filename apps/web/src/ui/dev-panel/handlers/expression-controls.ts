/**
 * Dev Panel Avatar Expressions, Pixar Eye-Lid Expressions, Morph & Sidekicks Handlers
 */

import { DURATION, EASING } from '../../../config/animation-constants.js';
import { avatarFeedback } from '../../avatar-feedback.ui.js';
import { avatarSidekicks, type SidekickIcon } from '../../avatar-sidekicks.ui.js';
import {
  ferniExpressions,
  initFerniExpressions,
  type EmotionalExpression,
} from '../../ferni-expressions.ui.js';
import { presenceUI } from '../../presence.ui.js';
import { log, trackedTimeout } from '../state.js';

export type DevPanelReaction =
  'doubleTake' | 'heldPose' | 'lookAway' | 'nervousEnergy' | 'delightSparkle';

export function triggerExpression(expression: string): void {
  const avatar = document.querySelector<HTMLElement>('#coachAvatar');

  switch (expression) {
    case 'chuckle':
      presenceUI.flashEmotion('happy', 1500);
      avatar?.animate(
        [
          { transform: 'translateX(0) rotate(0deg)' },
          { transform: 'translateX(-2px) rotate(-1deg)', offset: 0.1 },
          { transform: 'translateX(2px) rotate(1deg)', offset: 0.2 },
          { transform: 'translateX(-2px) rotate(-1deg)', offset: 0.3 },
          { transform: 'translateX(2px) rotate(1deg)', offset: 0.4 },
          { transform: 'translateX(0) rotate(0deg)' },
        ],
        { duration: DURATION.SLOWEST, easing: EASING.EASE_IN_OUT }
      );
      break;
    case 'empathy':
      presenceUI.setVoiceEmotion('empathetic');
      presenceUI.nod();
      trackedTimeout(() => presenceUI.setVoiceEmotion('neutral'), 2000);
      break;
    case 'delight':
      presenceUI.flashEmotion('excited', 2000);
      presenceUI.bounce();
      break;
    case 'contemplate':
      presenceUI.setVoiceEmotion('thoughtful');
      presenceUI.curiousTilt();
      trackedTimeout(() => presenceUI.setVoiceEmotion('neutral'), 3000);
      break;
    case 'encourage':
      presenceUI.flashEmotion('happy', 1500);
      presenceUI.nod();
      break;
    case 'surprise':
      presenceUI.flashEmotion('excited', 1500);
      avatar?.animate(
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.15)', offset: 0.2 },
          { transform: 'scale(0.95)', offset: 0.5 },
          { transform: 'scale(1)' },
        ],
        { duration: 600, easing: EASING.SPRING }
      );
      break;
    case 'settle':
      presenceUI.setVoiceEmotion('calm');
      avatar?.animate(
        [
          { transform: 'scale(1) translateY(0)' },
          { transform: 'scale(0.97) translateY(2px)', offset: 0.5 },
          { transform: 'scale(1) translateY(0)' },
        ],
        { duration: 1200, easing: EASING.EASE_IN_OUT }
      );
      break;
    case 'blink':
      presenceUI.blink();
      break;
    case 'success':
      avatarFeedback.success('Great job!');
      break;
    case 'error':
      avatarFeedback.error('Something went wrong');
      break;
    case 'warning':
      avatarFeedback.warning('Please check this');
      break;
    case 'info':
      avatarFeedback.info('Just so you know...');
      break;
  }
  log.info({ expression }, 'Triggered avatar expression');
}

export function triggerFerniExpression(expression: EmotionalExpression): void {
  initFerniExpressions();
  const holdDuration = expression === 'neutral' ? 0 : DURATION.CELEBRATION;
  ferniExpressions.setExpression(expression, DURATION.SLOW, holdDuration);
  log.info({ expression }, 'Triggered Ferni expression');
}

export function triggerFerniReaction(reaction: DevPanelReaction): void {
  initFerniExpressions();

  switch (reaction) {
    case 'doubleTake':
      ferniExpressions.realization();
      break;
    case 'heldPose':
      ferniExpressions.heldPose('happy', DURATION.SLOW);
      break;
    case 'lookAway':
      ferniExpressions.contemplation(2000);
      break;
    case 'nervousEnergy':
      ferniExpressions.noticing(1500);
      break;
    case 'delightSparkle':
      ferniExpressions.warmthSparkle();
      break;
    default:
      log.warn({ reaction }, 'Unknown Ferni reaction');
  }
  log.info({ reaction }, 'Triggered Ferni reaction');
}

export async function triggerFerniMorph(iconType: string): Promise<void> {
  initFerniExpressions();

  const icons: Record<string, string> = {
    lightbulb:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>',
    heart:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>',
    sparkles:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/></svg>',
  };

  const iconSvg = icons[iconType];
  if (!iconSvg) {
    log.warn({ iconType }, 'Unknown icon type for morph');
    return;
  }

  const iconElement = await ferniExpressions.morphTextToIcon(iconSvg, DURATION.MODERATE);
  await new Promise((resolve) => trackedTimeout(() => resolve(undefined), DURATION.CELEBRATION));
  await ferniExpressions.morphIconToText(iconElement);
  log.info({ iconType }, 'Completed Ferni morph');
}

export function triggerSidekick(iconName: string): void {
  avatarSidekicks.init();

  const validIcons: SidekickIcon[] = avatarSidekicks.icons;
  if (!validIcons.includes(iconName as SidekickIcon)) {
    log.warn({ iconName }, 'Unknown sidekick icon');
    return;
  }

  avatarSidekicks.show({
    icon: iconName as SidekickIcon,
    position: 'right',
    duration: 2500,
  });
  log.info({ iconName }, 'Triggered sidekick');
}
