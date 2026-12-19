/**
 * Frontier Admin Route: Learned Semantic + Acoustic Full-Duplex EOU Arbiter.
 *
 * Mounted behind `requireAdmin` at `POST /api/debug/cache/eou-arbiter`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  arbitrateSemanticEou,
  type EouTurnSignal,
} from '../../../services/platform/semantic-eou-arbiter.js';

type EouArbiterBody = Partial<EouTurnSignal>;

export async function handleFrontierSemanticEouRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<EouArbiterBody>(req);
  if (body === null || typeof body !== 'object') {
    sendError(res, 'Request body must be valid JSON', 400);
    return true;
  }

  if (
    typeof body.partialTranscript !== 'string' ||
    typeof body.silenceDurationMs !== 'number' ||
    typeof body.semanticCompletenessProb !== 'number' ||
    typeof body.pitchSlopeHzPerSec !== 'number' ||
    typeof body.trailingEnergyDb !== 'number' ||
    typeof body.vadSpeechProb !== 'number' ||
    typeof body.agentCurrentlySpeaking !== 'boolean'
  ) {
    sendError(res, 'Valid EouTurnSignal fields are required', 400);
    return true;
  }

  const decision = arbitrateSemanticEou({
    partialTranscript: body.partialTranscript,
    silenceDurationMs: body.silenceDurationMs,
    semanticCompletenessProb: body.semanticCompletenessProb,
    pitchSlopeHzPerSec: body.pitchSlopeHzPerSec,
    trailingEnergyDb: body.trailingEnergyDb,
    vadSpeechProb: body.vadSpeechProb,
    agentCurrentlySpeaking: body.agentCurrentlySpeaking,
    targetLatencyBudgetMs: body.targetLatencyBudgetMs,
  });

  sendJSON(res, { decision });
  return true;
}
