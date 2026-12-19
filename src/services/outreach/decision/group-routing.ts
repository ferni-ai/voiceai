/**
 * Outreach Decision Engine: Multi-Persona Group Outreach Routing.
 */

import { getLogger } from '../../../utils/safe-logger.js';
import {
  onNeedsMultiplePerspectives,
  onNeedsTeamRoundtable,
  onNeedsTeamSupport,
} from '../superhuman-outreach-bridge.js';
import type {
  OutreachTrigger,
  OutreachTriggerType,
  UserOutreachState,
} from '../decision-engine-types.js';
import { resolveOutreachUserName } from './channel-and-tone.js';

const log = getLogger().child({ service: 'outreach-decision-engine' });

const GROUP_TRIGGER_TYPES = new Set<OutreachTriggerType>([
  'team_insight',
  'collaborative_support',
  'planning',
  'team_roundtable',
]);

export function isGroupOutreachTrigger(
  trigger: OutreachTrigger,
  state: UserOutreachState
): boolean {
  if (GROUP_TRIGGER_TYPES.has(trigger.type)) return true;
  if (trigger.type === 'emotional_support' && trigger.priority === 'urgent') return true;
  if (trigger.type === 'celebration' && state.relationshipStage === 'deep') return true;
  if (trigger.type === 'milestone_approaching' && trigger.context?.complexity === 'high') {
    return true;
  }
  return false;
}

function resolveTopic(trigger: OutreachTrigger): string {
  const ctxTopic = trigger.context?.topic;
  if (typeof ctxTopic === 'string' && ctxTopic.length > 0) return ctxTopic;
  return trigger.reason;
}

export async function routeToGroupOutreach(
  trigger: OutreachTrigger,
  state: UserOutreachState
): Promise<void> {
  const preferredName = resolveOutreachUserName(trigger.userId);
  log.info(
    { userId: trigger.userId, type: trigger.type, priority: trigger.priority },
    '👥 Routing to group outreach'
  );

  if (trigger.type === 'team_roundtable') {
    await onNeedsTeamRoundtable(trigger.userId, {
      topic: resolveTopic(trigger),
      reason: trigger.reason,
      suggestedPersonas: trigger.context?.personas as string[] | undefined,
      collaborationMode: trigger.context?.mode as
        'discussion' | 'brainstorm' | 'support' | undefined,
      preferredName,
    });
    return;
  }

  if (trigger.type === 'team_insight') {
    await onNeedsMultiplePerspectives(trigger.userId, {
      topic: resolveTopic(trigger),
      insightSummary: trigger.reason,
      preferredName,
    });
    return;
  }

  if (trigger.type === 'planning' || trigger.type === 'milestone_approaching') {
    await onNeedsTeamRoundtable(trigger.userId, {
      topic: trigger.milestone || trigger.event || trigger.reason,
      reason: trigger.reason,
      collaborationMode: 'brainstorm',
      preferredName,
    });
    return;
  }

  if (trigger.type === 'celebration') {
    await onNeedsTeamSupport(trigger.userId, {
      type: 'celebration',
      description: trigger.milestone || trigger.reason,
      preferredName,
    });
    return;
  }

  const isUrgentSupport =
    (trigger.type === 'collaborative_support' || trigger.type === 'emotional_support') &&
    trigger.priority === 'urgent';
  await onNeedsTeamSupport(trigger.userId, {
    type: isUrgentSupport ? 'crisis' : 'complex_challenge',
    description: trigger.reason,
    preferredName,
    currentStruggles: state.context.currentStruggles,
  });
}
