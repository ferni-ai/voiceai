/**
 * Bundle Runtime, Naturalness, State, Referral & Dynamics Injections
 *
 * Appends sections 12–16 (bundle runtime, response naturalness, conversation
 * state, referral prompt, conversation dynamics, and data capture ack).
 *
 * @module agents/processors/context-injection/runtime-and-dynamics
 */

import { diag } from '../../../services/diagnostic-logger.js';
import { getResponseEnhancements } from '../../../speech/index.js';
import {
  buildReferralConversationContext,
  buildReferralPromptInjection,
} from '../../../intelligence/context-builders/engagement/referral-prompt.js';
import type { ConversationDynamicsResult } from '../conversation-dynamics.js';
import {
  buildConversationDynamicsInjections,
  type ConversationDynamicsResult as InjectionDynamicsResult,
} from '../injection-builders/index.js';
import type {
  BundleRuntimeContext,
  ContextInjection,
  EmotionalState,
  TurnAnalysisResult,
  TurnContext,
} from '../types.js';

export interface RuntimeAndDynamicsParams {
  ctx: TurnContext;
  analysisResult: TurnAnalysisResult;
  emotionalState: EmotionalState;
  bundleRuntimeContext: BundleRuntimeContext | undefined;
  conversationDynamics: ConversationDynamicsResult;
  resolvedUserId: string;
  injections: ContextInjection[];
}

function appendBundleRuntimeInjections(
  bundleRuntimeContext: BundleRuntimeContext | undefined,
  bundleRuntime: TurnContext['bundleRuntime'],
  injections: ContextInjection[]
): void {
  if (!bundleRuntimeContext) return;

  if (bundleRuntimeContext.modeTransitionPhrase) {
    const mode = bundleRuntime?.getCurrentMode();
    const modeGuidance = mode
      ? [
          `[PERSONA MODE: ${bundleRuntimeContext.currentMode.toUpperCase()}]`,
          `Style: ${mode.description}`,
          `Response length: ${mode.response_length}`,
          `Behaviors: ${mode.behaviors.join(', ')}`,
        ].join('\n')
      : '';

    injections.push({
      category: 'mode_transition',
      content: `[MODE SHIFT: ${bundleRuntimeContext.previousMode} -> ${bundleRuntimeContext.currentMode}]\nConsider transitioning with: "${bundleRuntimeContext.modeTransitionPhrase}"\n${modeGuidance}`,
      priority: 22,
    });
  }

  if (bundleRuntimeContext.situationalResponse) {
    const sr = bundleRuntimeContext.situationalResponse;
    const content =
      sr.type === 'celebration'
        ? `[CELEBRATION DETECTED: ${sr.situation}]\nUse this celebratory tone: "${sr.response}"`
        : `[SENSITIVE MOMENT: ${sr.situation}]\nRespond with care: "${sr.response}"\nAVOID phrases like: ${sr.avoidPhrases?.join(', ') || ''}`;
    injections.push({ category: 'situational_response', content, priority: 20 });
  }

  if (bundleRuntimeContext.pushbackDetected) {
    injections.push({
      category: 'pushback',
      content: `[USER PUSHBACK DETECTED: ${bundleRuntimeContext.pushbackDetected.type}]\nRespond with curiosity not defense: "${bundleRuntimeContext.pushbackDetected.response}"`,
      priority: 18,
    });
  }
}

async function appendReferralInjections(params: {
  ctx: TurnContext;
  analysisResult: TurnAnalysisResult;
  emotionalState: EmotionalState;
  resolvedUserId: string;
  injections: ContextInjection[];
}): Promise<void> {
  const { ctx, analysisResult, emotionalState, resolvedUserId, injections } = params;
  const { services, userData, persona, userText } = ctx;

  try {
    const relationshipStage =
      (services.userProfile?.relationshipStage as 'new' | 'building' | 'established' | 'deep') ||
      'building';

    const userMood: 'positive' | 'neutral' | 'struggling' =
      emotionalState.intensity < 0.3
        ? 'neutral'
        : emotionalState.primary?.toLowerCase().includes('joy') ||
            emotionalState.primary?.toLowerCase().includes('happy') ||
            emotionalState.primary?.toLowerCase().includes('excit')
          ? 'positive'
          : emotionalState.distressLevel > 0.5
            ? 'struggling'
            : 'neutral';

    const topics: string[] = analysisResult.analysis?.topics?.detected || [];
    const referralResult = await buildReferralPromptInjection({
      userId: resolvedUserId,
      personaId: persona.id,
      turnCount: userData.turnCount ?? 1,
      relationshipStage,
      userMood,
      recentTopics: topics,
      userText,
    });

    if (referralResult.shouldInject && referralResult.injection) {
      injections.push(referralResult.injection);
      diag.info('Referral prompt injected (natural trigger detected)');
    }

    const referralConversationContext = buildReferralConversationContext();
    if (referralConversationContext) {
      injections.push(referralConversationContext);
      diag.debug('Referral conversation context injected');
    }
  } catch (error) {
    diag.warn('Referral prompt injection failed (non-blocking)', { error: String(error) });
  }
}

function appendNaturalnessAndStateInjections(
  ctx: TurnContext,
  analysisResult: TurnAnalysisResult,
  injections: ContextInjection[]
): void {
  const { userData, persona, userText } = ctx;
  const { analysis } = analysisResult;
  const turnCount = userData.turnCount ?? 0;

  const enhancements = getResponseEnhancements({
    personaId: persona.id,
    turnCount,
    userEmotion: analysis.emotion.primary,
    topicWeight: 'medium',
    isQuestion: userText.includes('?'),
    isFollowUp: turnCount > 0,
    isGreeting: turnCount === 0,
    isPositiveMoment:
      analysis.emotion.primary === 'joy' || analysis.emotion.primary === 'anticipation',
  });

  if (enhancements.prefix) {
    injections.push({
      category: 'response_prefix',
      content: `[RESPONSE STYLE]\nStart your response with: "${enhancements.prefix.replace(/<[^>]+>/g, '')}"\nThen continue with your substantive response.\n\nNEVER SAY: "Good question", "Great question", "Well...", "That's a great point" - these are AI cliches. Just respond naturally.`,
      priority: 15,
    });
  }

  if (enhancements.suffix) {
    injections.push({
      category: 'catchphrase',
      content: `[CATCHPHRASE MOMENT]\nIf appropriate, weave in this signature phrase naturally: "${enhancements.suffix.replace(/<[^>]+>/g, '')}"`,
      priority: 12,
    });
  }

  if (userData.conversationState) {
    const convSummary = userData.conversationState.getSummaryForLLM();
    if (convSummary) {
      injections.push({
        category: 'conversation_state',
        content: `[CONVERSATION STATE]\n${convSummary}`,
        priority: 10,
      });
    }

    const wrapUp = userData.conversationState.shouldWrapUp();
    if (wrapUp.should) {
      injections.push({
        category: 'wrap_up',
        content: `[CONSIDER WRAPPING UP]\nReasons: ${wrapUp.reasons.join(', ')}\nLook for a natural moment to offer a graceful conclusion.`,
        priority: 8,
      });
    }
  }
}

/** Append bundle runtime, naturalness, state, referral, dynamics, and data capture ack. */
export async function appendRuntimeAndDynamicsInjections(
  params: RuntimeAndDynamicsParams
): Promise<void> {
  const {
    ctx,
    analysisResult,
    emotionalState,
    bundleRuntimeContext,
    conversationDynamics,
    resolvedUserId,
    injections,
  } = params;
  const { userData, bundleRuntime } = ctx;

  appendBundleRuntimeInjections(bundleRuntimeContext, bundleRuntime, injections);
  appendNaturalnessAndStateInjections(ctx, analysisResult, injections);
  await appendReferralInjections({
    ctx,
    analysisResult,
    emotionalState,
    resolvedUserId,
    injections,
  });

  const dynamicsForBuilder: InjectionDynamicsResult = {
    narrativeArc: conversationDynamics.narrativeArc,
    engagement: conversationDynamics.engagement
      ? {
          level: conversationDynamics.engagement.level as 'low' | 'medium' | 'high' | 'distracted',
          declining: conversationDynamics.engagement.declining,
          suggestedAction: conversationDynamics.engagement.suggestedAction,
          actionGuidance: conversationDynamics.engagement.actionGuidance,
        }
      : undefined,
    rhythm: conversationDynamics.rhythm
      ? {
          lengthMultiplier: conversationDynamics.rhythm.lengthMultiplier,
          energyLevel: conversationDynamics.rhythm.energyLevel as 'low' | 'medium' | 'high',
          guidance: conversationDynamics.rhythm.guidance,
        }
      : undefined,
    silence: conversationDynamics.silence,
  };
  injections.push(...buildConversationDynamicsInjections(dynamicsForBuilder));

  if (userData.dataCaptureAcknowledgment) {
    injections.push({
      category: 'data_capture',
      content: `[SAVED DATA: ${userData.dataCaptureAcknowledgment} - Acknowledge this naturally in your response, e.g., "Got it, I've saved that."]`,
      priority: 75,
    });
    userData.dataCaptureAcknowledgment = undefined;
  }
}
