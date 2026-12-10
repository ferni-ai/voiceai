/**
 * Advice Detector - For Counterfactual Memory
 *
 * Detects when Ferni gives advice in responses so we can track:
 * - What advice was given
 * - Whether user followed it
 * - What the outcome was
 *
 * This enables "Better than Human" insights like:
 * "Last time this pattern started, you didn't rest. Want to try something different?"
 *
 * @module services/superhuman/semantic-intelligence/advice-detector
 */

import { createLogger } from '../../../utils/safe-logger.js';
import { recordAgentAdvice } from './integration.js';
import { detectAdvice, type AdviceDetectionResult } from './advice-patterns.js';
import { isMemberIdentity } from '../../identity/member-identity.js';

const log = createLogger({ module: 'advice-detector' });

// ============================================================================
// MAIN TRACKING FUNCTION
// ============================================================================

/**
 * Analyze agent response for advice and record it if found.
 *
 * Runs from SessionStateManager.setLastAgentResponse once the reply is final.
 *
 * @param responseText - The final response text
 * @param context - Context about the conversation
 */
export async function trackAdviceInResponse(
  responseText: string,
  context: {
    userId: string;
    sessionId: string;
    personaId: string;
    topic?: string;
    userSituation?: string;
    userEmotion?: string;
  }
): Promise<void> {
  const { userId, sessionId, personaId, topic, userSituation, userEmotion } = context;

  if (!isMemberIdentity(userId)) {
    return; // Skip for anonymous users
  }

  // Detect advice
  const detection = detectAdvice(responseText);

  if (!detection.containsAdvice || !detection.adviceText || !detection.category) {
    return; // No advice detected
  }

  // Only track high-confidence advice
  if (detection.confidence < 0.6) {
    log.debug(
      { userId, confidence: detection.confidence, pattern: detection.matchedPattern },
      'Low-confidence advice skipped'
    );
    return;
  }

  // Record the advice for counterfactual memory
  try {
    await recordAgentAdvice({
      userId,
      sessionId,
      personaId,
      timestamp: new Date(),
      adviceText: detection.adviceText,
      topic: topic || 'general',
      category: detection.category,
      userSituation,
      userEmotion,
    });

    log.debug(
      {
        userId,
        category: detection.category,
        adviceLen: detection.adviceText.length,
        confidence: detection.confidence,
      },
      '📝 Advice tracked for counterfactual memory'
    );
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to track advice');
  }
}

// ============================================================================
// EXPORTS
// ============================================================================

// Re-exported for the modules that import them from here.
export { detectAdvice };
