/**
 * API routes for Anticipatory Action Staging Cards (/api/actions/staged/*).
 *
 * Mounted under /api/actions via src/api/action-routes.ts (after CORS, rate
 * limiting, and requireAuth). Returns false when ANTICIPATORY_ACTION_STAGING
 * is off for byte-identical flag-off parity.
 *
 * @module api/routes/staged-actions
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  getSharedStagingEngine,
  handleVoiceApproval,
  isAnticipatoryStagingEnabled,
  type ActionSafetyState,
  type AnticipatoryStagingEngine,
  type ConfirmationMethod,
  type FocusSuppressionContext,
  type OntologyPrediction,
} from '../../execution/staging/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { parseRequestBody, sendJsonResponse } from '../helpers.js';

const log = createLogger({ module: 'staged-actions-route' });

export interface StagedRouteContext {
  readonly route: string;
  readonly method: string;
  readonly userId: string;
  readonly engine?: AnticipatoryStagingEngine;
}

function asSafety(raw: unknown): ActionSafetyState {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    activeCrisis: obj.activeCrisis === true,
    minorHeld: obj.minorHeld === true,
    erasing: obj.erasing === true,
    calleeSpeaker: obj.calleeSpeaker === true,
    speakerVerified: obj.speakerVerified === undefined ? true : obj.speakerVerified === true,
  };
}

function asMethod(raw: unknown): ConfirmationMethod {
  if (raw === 'spoken_yes' || raw === 'app_tap' || raw === 'passkey') return raw;
  return 'app_tap';
}

export async function handleStagedActionRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  ctx: StagedRouteContext
): Promise<boolean> {
  if (!isAnticipatoryStagingEnabled()) {
    return false;
  }

  const engine = ctx.engine ?? getSharedStagingEngine();
  const sub = ctx.route.slice('/staged'.length);

  if ((sub === '' || sub === '/') && ctx.method === 'GET') {
    const cards = engine.listPendingCards(ctx.userId);
    log.debug({ route: '/staged', count: cards.length }, 'Listed pending staged action cards');
    sendJsonResponse(res, 200, { success: true, cards, count: cards.length });
    return true;
  }

  if (sub === '/stage' && ctx.method === 'POST') {
    const body = (await parseRequestBody(req)) as {
      prediction?: Omit<OntologyPrediction, 'userId'>;
      safety?: unknown;
      focus?: FocusSuppressionContext;
    };
    if (!body?.prediction || !Array.isArray(body.prediction.options)) {
      sendJsonResponse(res, 400, { success: false, error: 'prediction with options is required' });
      return true;
    }
    const result = engine.stagePrediction(
      { ...body.prediction, userId: ctx.userId },
      { safety: asSafety(body.safety), focus: body.focus }
    );
    log.info(
      { route: '/staged/stage', ok: result.ok, reasonCode: result.reasonCode },
      'Handled staged action creation request'
    );
    sendJsonResponse(res, result.ok ? 200 : 422, { success: result.ok, ...result });
    return true;
  }

  if (sub === '/approve' && ctx.method === 'POST') {
    const body = (await parseRequestBody(req)) as {
      cardId?: string;
      optionIndex?: number;
      method?: unknown;
      expectedActionHash?: string;
      safety?: unknown;
    };
    if (!body?.cardId) {
      sendJsonResponse(res, 400, { success: false, error: 'cardId is required' });
      return true;
    }
    const result = await engine.approveAndExecuteCard({
      userId: ctx.userId,
      cardId: body.cardId,
      optionIndex: body.optionIndex,
      method: asMethod(body.method),
      expectedActionHash: body.expectedActionHash,
      safety: asSafety(body.safety),
    });
    log.info(
      {
        route: '/staged/approve',
        cardId: body.cardId,
        ok: result.ok,
        reasonCode: result.reasonCode,
      },
      'Handled staged action approval request'
    );
    sendJsonResponse(res, result.ok ? 200 : 403, { success: result.ok, ...result });
    return true;
  }

  if (sub === '/voice-approve' && ctx.method === 'POST') {
    const body = (await parseRequestBody(req)) as {
      cardId?: string;
      utterance?: string;
      expectedActionHash?: string;
      safety?: unknown;
    };
    if (!body?.cardId || typeof body.utterance !== 'string') {
      sendJsonResponse(res, 400, { success: false, error: 'cardId and utterance are required' });
      return true;
    }
    const result = await handleVoiceApproval(engine, {
      userId: ctx.userId,
      cardId: body.cardId,
      utterance: body.utterance,
      expectedActionHash: body.expectedActionHash,
      safety: asSafety(body.safety),
    });
    log.info(
      {
        route: '/staged/voice-approve',
        cardId: body.cardId,
        intent: result.intent,
        ok: result.ok,
        reasonCode: result.reasonCode,
      },
      'Handled voice approval request for staged action card'
    );
    sendJsonResponse(res, result.ok ? 200 : 422, { success: result.ok, ...result });
    return true;
  }

  if (sub === '/undo' && ctx.method === 'POST') {
    const body = (await parseRequestBody(req)) as { cardId?: string };
    if (!body?.cardId) {
      sendJsonResponse(res, 400, { success: false, error: 'cardId is required' });
      return true;
    }
    const result = await engine.undoExecutedCard(ctx.userId, body.cardId);
    log.info(
      { route: '/staged/undo', cardId: body.cardId, ok: result.ok, reasonCode: result.reasonCode },
      'Handled staged action undo request'
    );
    sendJsonResponse(res, result.ok ? 200 : 409, { success: result.ok, ...result });
    return true;
  }

  if (sub === '/dismiss' && ctx.method === 'POST') {
    const body = (await parseRequestBody(req)) as { cardId?: string };
    if (!body?.cardId) {
      sendJsonResponse(res, 400, { success: false, error: 'cardId is required' });
      return true;
    }
    const ok = engine.dismissCard(ctx.userId, body.cardId);
    log.info(
      { route: '/staged/dismiss', cardId: body.cardId, ok },
      'Handled staged action dismiss'
    );
    sendJsonResponse(res, ok ? 200 : 404, { success: ok });
    return true;
  }

  return false;
}
