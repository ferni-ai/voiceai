/**
 * Outreach Decision Engine: Defaults, Channel Selection, Tone & Context Building.
 */

import { getLogger } from '../../../utils/safe-logger.js';
import { getUserContext } from '../context-aggregator.js';
import { isRequireFixOutreachNameOn } from '../engagement/personalization-engine.js';
import type { OutreachChannel, OutreachContext, OutreachTone } from '../persona-voice-generator.js';
import type {
  DecisionEngineConfig,
  OutreachTrigger,
  OutreachTriggerType,
  UserOutreachState,
} from '../decision-engine-types.js';

const log = getLogger().child({ service: 'outreach-decision-engine' });

export const DEFAULT_DECISION_ENGINE_CONFIG: DecisionEngineConfig = {
  checkIntervalMs: 60 * 1000,
  defaultQuietHoursStart: '22:00',
  defaultQuietHoursEnd: '08:00',
  defaultMaxPerDay: 3,
  defaultMaxPerWeek: 10,
  relationshipPermissions: {
    new: { allowedChannels: ['email'], maxPerWeek: 1 },
    building: { allowedChannels: ['email', 'sms'], maxPerWeek: 2 },
    established: { allowedChannels: ['email', 'sms', 'call'], maxPerWeek: 4 },
    deep: { allowedChannels: ['email', 'sms', 'call', 'voice_message'], maxPerWeek: 7 },
  },
  priorityWindows: {
    urgent: 1 * 60 * 60 * 1000,
    high: 4 * 60 * 60 * 1000,
    medium: 24 * 60 * 60 * 1000,
    low: 72 * 60 * 60 * 1000,
  },
};

const CHANNEL_FOR_TRIGGER_MAP: Partial<Record<OutreachTriggerType, OutreachChannel>> = {
  emotional_support: 'call',
  celebration: 'call',
  commitment_check: 'sms',
  habit_check: 'sms',
  thinking_of_you: 'sms',
  check_in: 'sms',
  growth_reflection: 'sms',
  shared_memory: 'sms',
  life_rhythm_prediction: 'sms',
  onboarding_welcome: 'sms',
  onboarding_nextday: 'sms',
  onboarding_topic_deepdive: 'sms',
  onboarding_first_week: 'sms',
  onboarding_momentum: 'sms',
  onboarding_two_week: 'email',
  content_share: 'email',
  insight_discovery: 'email',
  reengagement: 'email',
};

const TONE_FOR_TRIGGER_MAP: Partial<Record<OutreachTriggerType, OutreachTone>> = {
  celebration: 'celebratory',
  emotional_support: 'supportive',
  commitment_check: 'encouraging',
  habit_check: 'encouraging',
  thinking_of_you: 'casual',
  reengagement: 'casual',
  appointment_reminder: 'informative',
  event_countdown: 'celebratory',
  growth_reflection: 'encouraging',
  shared_memory: 'casual',
  life_rhythm_prediction: 'supportive',
  check_in: 'casual',
};

export function selectOutreachChannel(
  config: DecisionEngineConfig,
  trigger: OutreachTrigger,
  state: UserOutreachState
): OutreachChannel | null {
  const allowedByRelationship =
    config.relationshipPermissions[state.relationshipStage].allowedChannels;
  const allowedChannels = state.allowedChannels.filter((c) => allowedByRelationship.includes(c));
  if (allowedChannels.length === 0) return null;

  if (
    state.preferences.preferredChannel &&
    allowedChannels.includes(state.preferences.preferredChannel)
  ) {
    return state.preferences.preferredChannel;
  }

  if (trigger.priority === 'urgent') {
    if (allowedChannels.includes('call')) return 'call';
    if (allowedChannels.includes('sms')) return 'sms';
  }

  const channelForTrigger = CHANNEL_FOR_TRIGGER_MAP[trigger.type] ?? null;
  if (channelForTrigger && allowedChannels.includes(channelForTrigger)) {
    return channelForTrigger;
  }

  const rankedChannels = Object.entries(state.patterns.responseRateByChannel)
    .filter(([channel]) => allowedChannels.includes(channel as OutreachChannel))
    .sort(([, a], [, b]) => b - a);

  if (rankedChannels.length > 0) {
    return rankedChannels[0][0] as OutreachChannel;
  }

  return allowedChannels[0];
}

export function resolveOutreachUserName(userId: string): string {
  if (isRequireFixOutreachNameOn()) {
    try {
      const context = getUserContext(userId);
      if (context.personal.preferredName) return context.personal.preferredName;
      if (context.personal.firstName) return context.personal.firstName;
    } catch (err) {
      log.debug({ error: String(err), userId }, 'Outreach name lookup failed, using default');
    }
  }
  return 'there';
}

export function buildOutreachContext(
  trigger: OutreachTrigger,
  state: UserOutreachState
): OutreachContext {
  return {
    userId: trigger.userId,
    userName: resolveOutreachUserName(trigger.userId),
    relationshipStage: state.relationshipStage,
    trigger: {
      type: trigger.type,
      reason: trigger.reason,
      urgency: trigger.priority,
    },
    context: {
      recentTopics: state.context.recentTopics,
      recentWins: state.context.recentWins,
      currentStruggles: state.context.currentStruggles,
      upcomingEvents: state.context.upcomingEvents?.map((e) => e.description),
      emotionalState: state.context.emotionalState,
    },
    commitment: trigger.commitment,
    milestone: trigger.milestone,
    goal: trigger.goal,
    event: trigger.event,
  };
}

export function determineOutreachTone(trigger: OutreachTrigger): OutreachTone {
  if (trigger.priority === 'urgent') {
    return 'urgent';
  }
  return TONE_FOR_TRIGGER_MAP[trigger.type] ?? 'casual';
}
