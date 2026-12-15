/**
 * Voice Approval Handler for Anticipatory Action Staging Cards.
 *
 * Parses natural spoken approvals such as:
 *   - "Yes, send option two"
 *   - "Yes, book option 2"
 *   - "Yes, go ahead"
 *   - "Undo last action"
 *   - "No, dismiss that"
 *
 * Strictly rejects negated, tentative, or question utterances, and routes
 * recognized approvals through AnticipatoryStagingEngine with method='spoken_yes'.
 * Never logs raw user utterances (zero-PII logging).
 *
 * @module execution/staging/voice-approval-handler
 */

import type { ActionSafetyState } from '../../services/actions/action-policy.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { ApproveCardResult, UndoCardResult } from './staged-action-card.js';
import type { AnticipatoryStagingEngine } from './staging-engine.js';

const log = createLogger({ module: 'execution-voice-approval' });

type ParsedVoiceIntent =
  | { readonly kind: 'approve'; readonly optionIndex: number }
  | { readonly kind: 'undo' }
  | { readonly kind: 'dismiss' }
  | { readonly kind: 'unrecognized' };

const WORD_TO_INDEX: Readonly<Record<string, number>> = {
  one: 1,
  first: 1,
  two: 2,
  second: 2,
  three: 3,
  third: 3,
  four: 4,
  fourth: 4,
  five: 5,
  fifth: 5,
};

const NEGATIVE_RE =
  /\b(no|nope|nah|don't|dont|do not|never|stop|wait|hold on|maybe|not yet|skip|dismiss)\b/i;
const UNDO_RE = /\b(undo|revert|roll\s*back|take\s+that\s+back)\b/i;
const DISMISS_RE =
  /\b(dismiss|skip|no\s+thanks|don't\s+send|dont\s+send|never\s*mind|cancel\s+card)\b/i;
const AFFIRMATIVE_RE = /^(yes|yeah|yep|sure|okay|ok|go ahead|please|approve|confirm)\b/i;
const OPTION_RE = /\boption\s+(one|first|two|second|three|third|four|fourth|five|fifth|[1-9])\b/i;
const ACTION_VERB_RE = /\b(send|book|schedule|reschedule|update|delete|remove|do\s+it|option)\b/i;

function parseVoiceApprovalUtterance(utterance: string): ParsedVoiceIntent {
  const normalized = utterance.replace(/\s+/g, ' ').trim();
  if (!normalized) return { kind: 'unrecognized' };

  if (UNDO_RE.test(normalized)) {
    return { kind: 'undo' };
  }
  if (DISMISS_RE.test(normalized)) {
    return { kind: 'dismiss' };
  }
  if (normalized.endsWith('?') || NEGATIVE_RE.test(normalized)) {
    return { kind: 'unrecognized' };
  }
  if (!AFFIRMATIVE_RE.test(normalized)) {
    return { kind: 'unrecognized' };
  }
  const optionMatch = normalized.match(OPTION_RE);
  if (optionMatch) {
    const raw = optionMatch[1].toLowerCase();
    const numeric = Number.parseInt(raw, 10);
    const optionIndex = Number.isInteger(numeric) ? numeric : (WORD_TO_INDEX[raw] ?? 1);
    return { kind: 'approve', optionIndex };
  }
  if (ACTION_VERB_RE.test(normalized) || /^yes\b[.!]?$/i.test(normalized)) {
    return { kind: 'approve', optionIndex: 1 };
  }
  return { kind: 'unrecognized' };
}

export interface VoiceApprovalInput {
  readonly userId: string;
  readonly cardId: string;
  readonly utterance: string;
  readonly safety: ActionSafetyState;
  readonly expectedActionHash?: string;
}

export interface VoiceApprovalResult {
  readonly ok: boolean;
  readonly intent: ParsedVoiceIntent['kind'];
  readonly reasonCode: string;
  readonly approveResult?: ApproveCardResult;
  readonly undoResult?: UndoCardResult;
}

export async function handleVoiceApproval(
  engine: AnticipatoryStagingEngine,
  input: VoiceApprovalInput
): Promise<VoiceApprovalResult> {
  const parsed = parseVoiceApprovalUtterance(input.utterance);
  if (parsed.kind === 'approve') {
    const approveResult = await engine.approveAndExecuteCard({
      userId: input.userId,
      cardId: input.cardId,
      optionIndex: parsed.optionIndex,
      method: 'spoken_yes',
      safety: input.safety,
      expectedActionHash: input.expectedActionHash,
    });
    log.info(
      {
        cardId: input.cardId,
        intent: 'approve',
        optionIndex: parsed.optionIndex,
        ok: approveResult.ok,
        reasonCode: approveResult.reasonCode,
      },
      'Processed spoken approval for staged action card'
    );
    return {
      ok: approveResult.ok,
      intent: 'approve',
      reasonCode: approveResult.reasonCode,
      approveResult,
    };
  }

  if (parsed.kind === 'undo') {
    const undoResult = await engine.undoExecutedCard(input.userId, input.cardId);
    log.info(
      {
        cardId: input.cardId,
        intent: 'undo',
        ok: undoResult.ok,
        reasonCode: undoResult.reasonCode,
      },
      'Processed spoken undo for staged action card'
    );
    return {
      ok: undoResult.ok,
      intent: 'undo',
      reasonCode: undoResult.reasonCode,
      undoResult,
    };
  }

  if (parsed.kind === 'dismiss') {
    const dismissed = engine.dismissCard(input.userId, input.cardId);
    log.info(
      { cardId: input.cardId, intent: 'dismiss', ok: dismissed },
      'Processed spoken dismissal for staged action card'
    );
    return {
      ok: dismissed,
      intent: 'dismiss',
      reasonCode: dismissed ? 'DISMISSED' : 'CARD_NOT_PENDING',
    };
  }

  log.debug(
    { cardId: input.cardId, intent: 'unrecognized' },
    'Ignored unrecognized voice approval utterance'
  );
  return {
    ok: false,
    intent: 'unrecognized',
    reasonCode: 'UNRECOGNIZED_VOICE_INTENT',
  };
}
