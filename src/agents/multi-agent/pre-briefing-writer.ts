/**
 * Live `bogle_users/{uid}/pre_briefings` Writer for Persona Handoffs.
 *
 * Writes a sanitized, contact-data-free pre-briefing document to
 * `bogle_users/{uid}/pre_briefings` before every persona swap when
 * `SILENT_WHISPER_BUS=on`, folding in the leaving persona's desk and
 * ACL-verified silent specialist whispers so `HANDOFF_DESK` logs
 * `hadPreBriefing=true` on 100% of persona handoffs.
 *
 * Respects GDPR account erasure (`isErasedOrErasing` check before write) and
 * uses `safeSet` (`utils/safe-firestore.ts`). Logs counts/metadata only (0 PII).
 *
 * @module agents/multi-agent/pre-briefing-writer
 */
import type { DocumentData, DocumentReference, Firestore } from '@google-cloud/firestore';
import type { Env } from '../../config/env-flag.js';
import { isErasedOrErasing } from '../../utils/erasing-mark.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { safeSet } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getSilentWhisperBus, silentWhisperBusEnabled } from '../cognition/whisper-bus/index.js';
import { personaFirstName } from './handoff-brief.js';

const log = createLogger({ module: 'PreBriefingWriter' });

const PRE_BRIEFING_TTL_MS = 24 * 60 * 60 * 1000;

interface LiveDeskSnapshot {
  readonly fromPersonaId: string;
  readonly toPersonaId: string;
  readonly asked: readonly string[];
  readonly waiting?: string;
  readonly unfinished: readonly string[];
}

export interface LivePreBriefingInput {
  readonly userId: string | undefined;
  readonly fromPersonaId: string;
  readonly targetPersonaId: string;
  readonly desk: LiveDeskSnapshot | null;
  readonly conversationSummary?: string;
  readonly session?: object;
  readonly sanitizeText: (text: string) => string;
  readonly db?: Firestore | null;
  readonly env?: Env;
  readonly now?: number;
}

type PreBriefingTargetPersona = 'ferni' | 'peter-john' | 'maya' | 'alex' | 'jordan' | 'nayan';

interface LivePreBriefingDoc {
  id: string;
  userId: string;
  targetPersona: PreBriefingTargetPersona;
  context: string;
  relevantHistory: string[];
  suggestedApproach: string;
  createdAt: string;
  expiresAt: string;
  used: boolean;
}

export interface LivePreBriefingResult {
  readonly preBriefing: LivePreBriefingDoc;
  readonly whisperBlock: string | undefined;
  readonly persisted: boolean;
}

function normalizeTargetPersona(personaId: string): PreBriefingTargetPersona {
  if (personaId === 'peter-john') return 'peter-john';
  if (personaId.startsWith('maya')) return 'maya';
  if (personaId.startsWith('alex')) return 'alex';
  if (personaId.startsWith('jordan')) return 'jordan';
  if (personaId.startsWith('nayan')) return 'nayan';
  return 'ferni';
}

function buildContextLines(
  input: LivePreBriefingInput,
  whispers: readonly string[]
): { context: string; relevantHistory: string[]; suggestedApproach: string } {
  const fromName = personaFirstName(input.fromPersonaId);
  const relevantHistory: string[] = [];
  const contextParts: string[] = [];

  if (input.desk) {
    for (const line of input.desk.asked) {
      const clean = input.sanitizeText(line);
      if (clean) relevantHistory.push(clean);
    }
    if (input.desk.waiting) {
      const cleanWait = input.sanitizeText(input.desk.waiting);
      if (cleanWait) contextParts.push(`Pending confirmation: ${cleanWait}`);
    }
    for (const item of input.desk.unfinished) {
      const cleanItem = input.sanitizeText(item);
      if (cleanItem) relevantHistory.push(cleanItem);
    }
  }

  if (input.conversationSummary) {
    const cleanSummary = input.sanitizeText(input.conversationSummary);
    if (cleanSummary) contextParts.push(cleanSummary);
  }

  for (const w of whispers) {
    const cleanWhisper = input.sanitizeText(w);
    if (cleanWhisper) relevantHistory.push(cleanWhisper);
  }

  const context =
    contextParts.length > 0
      ? contextParts.join(' | ')
      : relevantHistory.length > 0
        ? `Live handoff from ${fromName}: ${relevantHistory[0]}`
        : `Direct handoff from ${fromName}; no prior task details on desk.`;

  const suggestedApproach = input.desk?.waiting
    ? 'Confirm whether the caller still wants the pending action before acting.'
    : relevantHistory.length > 0
      ? 'Pick up the active thread naturally in your own words.'
      : 'Greet warmly and invite what they would like to focus on.';

  return { context, relevantHistory, suggestedApproach };
}

/**
 * Writes a live pre-briefing document to `bogle_users/{uid}/pre_briefings` before
 * persona swap. Returns null when `SILENT_WHISPER_BUS` is off, `userId` is missing,
 * Firestore is unavailable, or the user's record is erased/erasing.
 */
export async function writeLivePreBriefing(
  input: LivePreBriefingInput
): Promise<LivePreBriefingResult | null> {
  if (!silentWhisperBusEnabled(input.env)) return null;
  if (!input.userId) return null;

  const db = input.db !== undefined ? input.db : getFirestoreDb();
  if (!db) {
    log.warn(
      { targetPersona: input.targetPersonaId, reason: 'firestore_unavailable' },
      'LIVE_PRE_BRIEFING_SKIPPED'
    );
    return null;
  }

  const now = input.now ?? Date.now();
  const whispers =
    getSilentWhisperBus(input.session)?.peekWhispersForHandoff(input.targetPersonaId) ?? [];
  const { context, relevantHistory, suggestedApproach } = buildContextLines(input, whispers);

  const briefing: LivePreBriefingDoc = {
    id: `brief_${now}_${Math.random().toString(36).slice(2, 9)}`,
    userId: input.userId,
    targetPersona: normalizeTargetPersona(input.targetPersonaId),
    context,
    relevantHistory,
    suggestedApproach,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + PRE_BRIEFING_TTL_MS).toISOString(),
    used: false,
  };

  try {
    const userDocRef = db.collection('bogle_users').doc(input.userId);
    const userSnap = await userDocRef.get();
    if (isErasedOrErasing(userSnap)) {
      log.info(
        { targetPersona: input.targetPersonaId, skippedErasing: true },
        'LIVE_PRE_BRIEFING_SKIPPED_ERASING'
      );
      return null;
    }

    const briefingRef: DocumentReference<DocumentData> = userDocRef
      .collection('pre_briefings')
      .doc(briefing.id);
    await safeSet(briefingRef, briefing);

    const whisperBlock =
      whispers.length > 0 ? `[SILENT SPECIALIST WHISPERS]\n${whispers.join('\n')}` : undefined;

    log.info(
      {
        targetPersona: input.targetPersonaId,
        persisted: true,
        whisperCount: whispers.length,
        hasDesk: Boolean(
          input.desk &&
          (input.desk.asked.length > 0 ||
            Boolean(input.desk.waiting) ||
            input.desk.unfinished.length > 0)
        ),
        historyCount: relevantHistory.length,
      },
      'LIVE_PRE_BRIEFING_WRITTEN'
    );

    return { preBriefing: briefing, whisperBlock, persisted: true };
  } catch (error) {
    log.error(
      { targetPersona: input.targetPersonaId, error: String(error) },
      'LIVE_PRE_BRIEFING_WRITE_FAILED'
    );
    return null;
  }
}
