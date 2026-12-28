/**
 * Celebration, Engagement, Proactive Outreach & Cinematic Experience Handlers
 *
 * Handles warmth celebrations, engagement badges/streaks, proactive outreach, and seasonal moments.
 */

import { delightService } from '../../services/delight.service.js';
import type {
  CelebrationEvent,
  DataMessage,
  EngagementDataEvent,
  EngagementTriggerEvent,
} from '../../types/events.js';
import { ferni } from '../../ui/better-than-human.ui.js';
import { celebrationsUI } from '../../ui/celebrations.ui.js';
import { engagementTriggerUI } from '../../ui/engagement-trigger.ui.js';
import { ferniExpressions } from '../../ui/ferni-expressions.ui.js';
import { messageUI } from '../../ui/message.ui.js';
import { presenceUI } from '../../ui/presence.ui.js';
import { proactiveOutreachUI, type ProactiveOutreachData } from '../../ui/proactive-outreach.ui.js';
import { soundUI } from '../../ui/sound.ui.js';
import { waveformUI } from '../../ui/waveform.ui.js';
import { winterSolsticeMoment, type SolsticeContext } from '../../ui/winter-solstice.ui.js';
import { createLogger } from '../../utils/logger.js';
import type { CinematicExperienceEvent } from './types.js';

const log = createLogger('DataMessageHandlers');

const STREAK_MILESTONES = [3, 7, 14, 21, 30, 60, 90, 100, 365];

/**
 * Handle celebration events from the agent.
 */
export function processCelebration(event: CelebrationEvent, canPlayHaptic: () => boolean): void {
  if (event.celebrationType === 'milestone' || event.celebrationType === 'achievement') {
    celebrationsUI.warmthGlow({ intensity: 'warm' });
    if (canPlayHaptic()) delightService.haptic('light');
    waveformUI.celebrate();
    ferniExpressions.heldPose('excited', 600);

    if (event.message) {
      celebrationsUI.celebrateMilestone(event.message);
    }
  }

  // Aha moment / good news: no chime while agent is speaking
  if (event.celebrationType === 'aha_moment' || event.celebrationType === 'good_news') {
    celebrationsUI.gentleBounce();
    celebrationsUI.warmthGlow({ intensity: 'gentle' });
    if (canPlayHaptic()) delightService.haptic('light');
    presenceUI.bounce();
    presenceUI.flashEmotion('encouraging', 800);

    if (event.celebrationType === 'aha_moment') {
      ferniExpressions.realization();
    } else {
      ferniExpressions.delight();
    }
  }
}

/**
 * Handle engagement data updates (streaks, conversation counts, predictions).
 */
export function handleEngagementData(event: EngagementDataEvent): void {
  log.debug('📊 Engagement data received:', {
    streak: event.streak,
    totalConversations: event.totalConversations,
    hasPredictions: !!event.predictions?.length,
  });

  if (event.predictions && event.predictions.length > 0) {
    engagementTriggerUI.updateBadges({ predictionsReady: event.predictions.length });
  }

  if (event.streak && event.streak > 0 && STREAK_MILESTONES.includes(event.streak)) {
    log.info('🎯 Streak milestone!', { streak: event.streak });
    celebrationsUI.warmthGlow({ intensity: 'gentle' });
  }
}

/**
 * Handle engagement triggers (streaks, rituals, predictions).
 */
export function handleEngagementTrigger(event: EngagementTriggerEvent): void {
  log.debug('Engagement trigger:', event.triggerType, event.message);

  switch (event.triggerType) {
    case 'streak_due':
      engagementTriggerUI.updateBadges({ ritualsdue: 1, streakAtRisk: event.priority === 'high' });
      engagementTriggerUI.pulseEngagement();
      break;
    case 'streak_milestone':
      celebrationsUI.warmthGlow({ intensity: 'gentle' });
      delightService.haptic('medium');
      break;
    case 'prediction_result':
      engagementTriggerUI.updateBadges({ predictionsReady: 1 });
      break;
    case 'ritual_reminder':
      engagementTriggerUI.pulseEngagement();
      break;
  }

  if (event.priority === 'high' && event.message) {
    messageUI.show(event.message, 'info', 4000);
  }
}

/**
 * Type guard for proactive outreach messages.
 */
export function isProactiveOutreachMessage(
  message: DataMessage
): message is DataMessage & { data: ProactiveOutreachData } {
  return (
    message.type === 'proactive_outreach' &&
    typeof message.data === 'object' &&
    message.data !== null
  );
}

/**
 * Handle proactive outreach events from the backend.
 */
export function handleProactiveOutreach(
  message: DataMessage & { data: ProactiveOutreachData }
): void {
  const outreach = message.data;

  log.info(
    { type: outreach.type, personaId: outreach.personaId },
    '💭 BETTER THAN HUMAN: Proactive outreach received'
  );

  proactiveOutreachUI.show(outreach);
  soundUI.play('message');

  const { playMicroExpression } = ferni;
  playMicroExpression('recognition');

  setTimeout(() => {
    ferniExpressions.setExpression('warm', 400, 2000);
  }, 100);

  if (outreach.type === 'life_event') {
    setTimeout(() => {
      playMicroExpression('concern_flash');
      ferniExpressions.setExpression('holdingSpace', 500, 2500);
    }, 300);
  } else if (outreach.type === 'celebration' || outreach.type === 'growth_reflection') {
    setTimeout(() => {
      playMicroExpression('delight_flash');
    }, 200);
  } else if (outreach.type === 'thinking_of_you' || outreach.type === 'random_warmth') {
    setTimeout(() => {
      playMicroExpression('warmth_pulse');
    }, 200);
  }

  document.dispatchEvent(
    new CustomEvent('ferni:data-message', {
      detail: message,
    })
  );
}

/**
 * Handle cinematic experience events (e.g. Winter Solstice).
 */
export function handleCinematicExperience(event: CinematicExperienceEvent): void {
  log.info('🌟 Cinematic experience triggered', { experience: event.experience });

  switch (event.experience) {
    case 'winter-solstice': {
      const solsticeContext: SolsticeContext = {
        userName: event.context?.userName,
        conversationsThisYear: event.context?.conversationsThisYear,
        daysSinceFirstChat: event.context?.daysSinceFirstChat,
        relationshipStage: event.context?.relationshipStage,
        topTopics: event.context?.topTopics,
        unlockedTeamMembers: event.context?.unlockedTeamMembers,
      };
      void winterSolsticeMoment.play(solsticeContext);
      break;
    }

    case 'new-year':
      log.warn('New Year experience not yet implemented');
      break;

    default:
      log.warn({ experience: event.experience }, 'Unknown cinematic experience');
  }
}
