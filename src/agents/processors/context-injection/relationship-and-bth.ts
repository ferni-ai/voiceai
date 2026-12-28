/**
 * Relationship Stage, Better Than Human & Value Capture Injections
 *
 * Appends session dynamics, relationship-stage guidance, Better Than Human
 * orchestrator actions, ambient awareness, and value-capture detection.
 *
 * @module agents/processors/context-injection/relationship-and-bth
 */

import { diag } from '../../../services/diagnostic-logger.js';
import { getBetterThanHuman } from '../../../conversation/superhuman/index.js';
import { valueCapture } from '../../../services/monetization/value-capture.js';
import {
  buildAmbientAwarenessInjections,
  buildSessionDynamicsInjection,
} from '../injection-builders/index.js';
import type { ContextInjection, TurnAnalysisResult, TurnContext } from '../types.js';

type BthStage = 'new_acquaintance' | 'getting_to_know' | 'trusted_advisor' | 'old_friend';

const BTH_STAGE_MAP: Record<string, BthStage> = {
  stranger: 'new_acquaintance',
  acquaintance: 'getting_to_know',
  friend: 'trusted_advisor',
  trusted_advisor: 'old_friend',
};

function resolveRelationshipGuidance(totalConversations: number): string {
  if (totalConversations <= 1) {
    return `This is early in your relationship. Be warm but don't presume intimacy.
Don't reference "our conversations" or "as we've discussed" yet.
Focus on getting to know them. Ask their name if you don't know it.`;
  }
  if (totalConversations <= 5) {
    return `You're getting to know each other. Building rapport.
You can reference previous conversations but keep it light.
Share some of yourself - it builds trust.`;
  }
  if (totalConversations <= 20) {
    return `You have history together. They trust you.
Reference past conversations when relevant. Remember details.
You can go deeper - they've shown you who they are.`;
  }
  return `Deep relationship. Real trust. They've let you in.
You know their patterns, their fears, their dreams.
Speak with the intimacy of someone who truly knows them.`;
}

function appendRelationshipStageInjection(ctx: TurnContext, injections: ContextInjection[]): void {
  const { services, userData } = ctx;
  try {
    const relationshipStage = services.userProfile?.relationshipStage || userData.relationshipStage;
    const totalConversations = services.userProfile?.totalConversations || 1;
    const firstMet = services.userProfile?.createdAt;

    if (!relationshipStage && totalConversations <= 1) return;

    const stageName = String(relationshipStage || 'building');
    const daysKnown = firstMet
      ? Math.floor((Date.now() - new Date(firstMet).getTime()) / (1000 * 60 * 60 * 24))
      : 0;

    injections.push({
      category: 'relationship_stage',
      content: `[RELATIONSHIP CONTEXT]
Stage: ${stageName}
Conversations: ${totalConversations}
${daysKnown > 0 ? `Days known: ${daysKnown}` : 'First meeting today'}

${resolveRelationshipGuidance(totalConversations)}`,
      priority: 85,
    });

    diag.debug('Relationship stage injected', {
      stage: stageName,
      conversations: totalConversations,
    });
  } catch (relationshipError) {
    diag.debug('Relationship stage injection skipped', { error: String(relationshipError) });
  }
}

function appendBetterThanHumanInjections(params: {
  ctx: TurnContext;
  analysisResult: TurnAnalysisResult;
  resolvedUserId: string;
  hour: number;
  dayOfWeek: number;
  injections: ContextInjection[];
}): void {
  const { ctx, analysisResult, resolvedUserId, hour, dayOfWeek, injections } = params;
  const { services, userData, persona, userText } = ctx;
  const { analysis } = analysisResult;

  try {
    const bthSessionId = services.sessionId || `session-${Date.now()}`;
    const sessionCount = services.userProfile?.totalConversations || 0;
    const bthOrchestrator = getBetterThanHuman(
      resolvedUserId,
      bthSessionId,
      persona.id,
      sessionCount
    );

    const userStage = userData.relationshipStage;
    const bthRelationshipStage: BthStage =
      (userStage ? BTH_STAGE_MAP[userStage] : undefined) || 'getting_to_know';
    const timeOfDay: 'morning' | 'afternoon' | 'evening' | 'night' =
      hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 21 ? 'evening' : 'night';

    const insight = bthOrchestrator.analyze({
      userMessage: userText,
      turnCount: userData.turnCount || 0,
      sessionCount,
      topic: analysis.topics?.detected?.[0],
      emotion: analysis.emotion.primary,
      isSessionStart: (userData.turnCount || 0) <= 1,
      relationshipStage: bthRelationshipStage,
      personaId: persona.id,
      userId: resolvedUserId,
      sessionId: bthSessionId,
      timeOfDay,
      dayOfWeek,
    });

    if (insight?.prioritizedActions && insight.prioritizedActions.length > 0) {
      const topActions = insight.prioritizedActions.slice(0, 4);
      for (const action of topActions) {
        if (action.content && action.priority > 0.35) {
          injections.push({
            category: 'superhuman_insight',
            content: `[BETTER THAN HUMAN - ${action.type}]
${action.content}

${action.reason ? `Why: ${action.reason}` : ''}
Placement: ${action.placement || 'natural'} - weave this in naturally.`,
            priority: Math.round(action.priority * 100),
          });
        }
      }

      if (topActions.length > 0) {
        diag.info('BetterThanHuman insights active', {
          count: topActions.length,
          types: topActions.map((a) => a.type).join(', '),
        });
      }
    }
  } catch (bthError) {
    diag.debug('BetterThanHuman orchestration skipped', { error: String(bthError) });
  }
}

/** Append session dynamics, relationship stage, BTH orchestrator, ambient, and value capture. */
export async function appendRelationshipAndBthInjections(params: {
  ctx: TurnContext;
  analysisResult: TurnAnalysisResult;
  resolvedUserId: string;
  hour: number;
  dayOfWeek: number;
  injections: ContextInjection[];
}): Promise<void> {
  const { ctx, resolvedUserId, injections } = params;
  const { services, userData, userText } = ctx;

  const sessionDynamicsInjection = buildSessionDynamicsInjection(services.sessionId);
  if (sessionDynamicsInjection) {
    injections.push(sessionDynamicsInjection);
    diag.debug('Session dynamics injected', {
      phase: sessionDynamicsInjection.content.split('\n')[0],
    });
  }

  appendRelationshipStageInjection(ctx, injections);
  appendBetterThanHumanInjections(params);

  const ambientInjections = buildAmbientAwarenessInjections(userData);
  injections.push(...ambientInjections);

  try {
    const valueEvent = await valueCapture.detect({
      userId: resolvedUserId,
      message: userText,
      conversationId: services.sessionId,
    });

    if (valueEvent) {
      diag.info('Value event detected', {
        type: valueEvent.type,
        estimatedValue: valueEvent.estimatedValueCents,
      });

      const mutableUserData = userData as Record<string, unknown>;
      mutableUserData.lastValueEvent = {
        type: valueEvent.type,
        eventId: valueEvent.id,
        timestamp: valueEvent.createdAt,
      };

      const recentValuePromptCount = (mutableUserData.valuePromptCount as number) || 0;
      const shouldShow = valueCapture.shouldShow({
        event: valueEvent,
        recentValuePromptCount,
        conversationTurnCount: userData.turnCount || 0,
      });

      if (shouldShow) {
        mutableUserData.shouldPromptValueCapture = true;
        mutableUserData.valuePromptCount = recentValuePromptCount + 1;
      }
    }
  } catch (valueError) {
    diag.debug('Value capture detection skipped', { error: String(valueError) });
  }
}
