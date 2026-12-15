/**
 * Attaches the non-intrusive 2-question voice wellbeing & social-vitality micro check-in
 * to a live voice session, behind LIFE_OUTCOME_LEDGER=on.
 *
 * Mirrors mind-note-hook.ts: prefetches consent/cooldown state in the background on call start,
 * counts final caller turns, and injects one optional guidance note via `addRecallNotes`
 * (inheriting CRISIS_NO_MEMORY_RECALL) only when all safety, consent, and cooldown gates pass.
 *
 * @module agents/multi-agent/micro-checkin-hook
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { isMemberIdentity } from '../../services/identity/member-identity.js';
import {
  evaluateMicroCheckinSchedule,
  hasCheckinPrompted,
  markCheckinPrompted,
  readCheckinState,
  type CheckinReadinessSnapshot,
  type CheckinState,
  type MicroCheckinQuestion,
} from '../../services/outcomes/index.js';
import { writeHeld } from '../../utils/minor-care.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  addRecallNotes,
  callerMemoryNote,
  crisisSignalOnCall,
  type RecallAgent,
} from './recall-note.js';

const log = createLogger({ module: 'micro-checkin-hook' });

interface SessionEvents {
  on: (event: string, listener: (event: unknown) => void) => unknown;
  off?: (event: string, listener: (event: unknown) => void) => unknown;
}

export interface MicroCheckinHookDeps {
  readonly userId: string;
  readonly sessionId: string;
  readonly env?: Env;
  readonly readState?: (userId: string) => Promise<CheckinState>;
  readonly crisisRisk?: (sessionId: string) => boolean;
  readonly isMinorHeld?: (userId: string, sessionId: string) => boolean;
  readonly nowMs?: () => number;
}

export function lifeOutcomeLedgerOn(env: Env = process.env): boolean {
  return flagOn('LIFE_OUTCOME_LEDGER', env);
}

function buildCheckinGuidanceNote(questions: readonly MicroCheckinQuestion[]): string {
  const lines = questions.map((q, idx) => `${idx + 1}. "${q.prompt}"`);
  return [
    'Optional periodic check-in (eligible on this call — only weave in naturally if the caller is calm and has a moment; skip completely if they are busy, rushed, or upset):',
    ...lines,
  ].join('\n');
}

/** Prefetches consent/cooldown state and listens for final caller turns. Returns detach handle. */
export function attachMicroCheckinHook(
  session: SessionEvents,
  agent: RecallAgent,
  deps: MicroCheckinHookDeps
): { ready: Promise<void>; detach: () => void } {
  const env = deps.env ?? process.env;
  if (
    !lifeOutcomeLedgerOn(env) ||
    !isMemberIdentity(deps.userId) ||
    !deps.sessionId ||
    hasCheckinPrompted(deps.sessionId)
  ) {
    return { ready: Promise.resolve(), detach: () => undefined };
  }

  let state: CheckinState | null = null;
  let turnsInCurrentCall = 0;
  let prompted = false;
  let detached = false;

  const ready = (deps.readState ?? readCheckinState)(deps.userId)
    .then((loaded) => {
      if (!detached) state = loaded;
    })
    .catch((error: unknown) => {
      log.warn(
        {
          action: 'prefetch_failed',
          errorKind: error instanceof Error ? error.name : typeof error,
        },
        'Micro check-in state prefetch failed'
      );
    });

  const onTranscript = (event: unknown): void => {
    if (detached || prompted || !state || hasCheckinPrompted(deps.sessionId)) return;
    const evt = event as { transcript?: string; isFinal?: boolean };
    const transcript = evt.transcript?.trim();
    if (!transcript || evt.isFinal !== true) return;
    turnsInCurrentCall += 1;

    const crisis = deps.crisisRisk
      ? deps.crisisRisk(deps.sessionId)
      : crisisSignalOnCall(deps.sessionId, transcript);
    const minorHeld = deps.isMinorHeld
      ? deps.isMinorHeld(deps.userId, deps.sessionId)
      : writeHeld(deps.userId, deps.sessionId, env);
    const readiness: CheckinReadinessSnapshot = {
      state: crisis ? 'active' : 'none',
      distressed: crisis,
      receptivity: 'medium',
      minorHeld,
      consented: state.consented,
    };

    const nowMs = (deps.nowMs ?? Date.now)();
    const decision = evaluateMicroCheckinSchedule({
      readiness,
      nowMs,
      lastCheckinAtMs: state.lastCheckinAtMs,
      lastCallHadCheckin: state.lastCallHadCheckin,
      turnsInCurrentCall,
      env,
    });
    if (!decision.shouldPrompt) return;

    prompted = true;
    markCheckinPrompted(deps.sessionId, state.priorCompositeBaseline, nowMs);
    const note = buildCheckinGuidanceNote(decision.questions);
    addRecallNotes(agent, [callerMemoryNote(note, undefined, env)], transcript); // CRISIS_NO_MEMORY_RECALL
  };

  session.on('user_input_transcribed', onTranscript);
  return {
    ready,
    detach: () => {
      detached = true;
      session.off?.('user_input_transcribed', onTranscript);
    },
  };
}
