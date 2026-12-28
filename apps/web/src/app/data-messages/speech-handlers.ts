/**
 * Speech & Conversation Tracking Handlers
 *
 * Processes agent/user speech turns, partial utterances, insights, and topics.
 */

import { conversationTracker } from '../../services/conversation-tracker.service.js';
import {
  estimateMomentType,
  isCaptureEnabled,
  mightContainMoment,
  queueMoment,
  type CapturedMoment,
} from '../../services/journal-capture.service.js';
import { smartPromptTracker } from '../../services/roadmap.service.js';
import type { DataMessage } from '../../types/events.js';
import { ferni } from '../../ui/better-than-human.ui.js';
import { createLogger } from '../../utils/logger.js';
import {
  analyzeForMicroExpression,
  detectAnticipatedTone,
  estimateEnergyFromText,
} from '../../utils/tone-detection.js';
import type { PartialSpeechEvent } from './types.js';

const log = createLogger('DataMessageHandlers');

// Last agent response - for repeat functionality
let lastAgentResponse: { text: string; personaId?: string; timestamp: number } | null = null;

/**
 * Get the last agent response for repeat functionality.
 */
export function getLastAgentResponse(): { text: string; personaId?: string } | null {
  return lastAgentResponse;
}

/**
 * Clear the last agent response (on session end).
 */
export function clearLastAgentResponse(): void {
  lastAgentResponse = null;
}

/**
 * Track agent message for conversation history and repeat functionality.
 */
export function handleAgentUtterance(message: DataMessage): void {
  if (typeof message['text'] !== 'string') return;
  const agentText = message['text'];
  const personaId = message['personaId'] as string | undefined;

  conversationTracker.addMessage('agent', agentText, personaId);
  lastAgentResponse = {
    text: agentText,
    personaId,
    timestamp: Date.now(),
  };
}

/**
 * Track user message for conversation history, micro-expressions, roadmap prompts, and journal capture.
 */
export function handleUserUtterance(message: DataMessage): void {
  if (typeof message['text'] !== 'string') return;
  const userText = message['text'];
  conversationTracker.addMessage('user', userText);

  // Trigger micro-expressions based on user utterance content
  const microParams = analyzeForMicroExpression(userText);
  ferni.detectAndTriggerMicroExpression(microParams);
  log.debug('🚀 Micro-expression analysis', {
    tone: microParams.tone,
    intensity: microParams.intensity,
  });

  // Analyze user text for upcoming feature recommendations
  smartPromptTracker.analyzeText(userText);

  // Detect meaningful moments for auto-journaling when enabled
  if (isCaptureEnabled() && mightContainMoment(userText)) {
    const momentType = estimateMomentType(userText);
    if (momentType) {
      const moment: CapturedMoment = {
        id: `moment_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        type: momentType,
        content: userText,
        themes: [],
        intensity: microParams.intensity ?? 0.7,
        timestamp: new Date().toISOString(),
        conversationId: message['conversationId'] as string | undefined,
        personaId: message['personaId'] as string | undefined,
      };
      queueMoment(moment);
      log.info('📔 Meaningful moment detected', { type: momentType });
    }
  }
}

const CONCERN_PATTERNS = [
  /\b(can't|cannot) (take|handle|do|deal)/i,
  /\b(hate|worst|terrible|awful|horrible)\b/i,
  /\b(failing|failed|failure|mess|disaster)\b/i,
  /\bi('m| am) (so )?(tired|exhausted|done|over it)\b/i,
  /\b(hopeless|pointless|why bother|give up)\b/i,
  /\bno one (understands|cares|listens)\b/i,
];

/**
 * Handle partial speech for real-time emotional anticipation and early concern detection.
 */
export function handlePartialSpeech(event: PartialSpeechEvent): void {
  const { text } = event;
  if (text.length < 15) return;

  const tone = detectAnticipatedTone(text);
  const energy = estimateEnergyFromText(text);

  ferni.anticipateEmotion({
    transcript: text,
    tone,
    energy,
  });

  if (CONCERN_PATTERNS.some((pattern) => pattern.test(text))) {
    ferni.analyzeConcern({ transcript: text });
    log.debug('🛡️ Concern signal detected in partial:', { textLength: text.length });
  }

  log.debug('🔮 Anticipation from partial:', { tone, energy, textLength: text.length });
}

export function handleInsightMessage(message: DataMessage): void {
  if (typeof message['content'] === 'string') {
    conversationTracker.addInsight(message['content']);
  }
}

export function handleTopicMessage(message: DataMessage): void {
  if (typeof message['topic'] === 'string') {
    conversationTracker.addTopic(message['topic']);
  }
}
