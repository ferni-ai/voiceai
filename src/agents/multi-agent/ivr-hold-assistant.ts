/**
 * IVR / DTMF Phone-Tree Navigation & Sit-on-Hold Assistant (`IVR_HOLD_ASSISTANT`, off by default).
 *
 * Gives Ferni real-world phone-tree superpowers:
 * 1. `sendDtmfSequence`: sends validated RFC-4733 DTMF tones (`0-9`, `*`, `#`, `w` pause) over
 *    LiveKit SIP via `localParticipant.publishDtmf(code, digit)`.
 * 2. `createHoldAssistantMonitor`: detects automated IVR / hold-queue announcements so Ferni waits
 *    silently instead of talking over hold music, then detects when a live human rep picks up and
 *    fires a high-priority callback / owner-room alert immediately.
 *
 * @module agents/multi-agent/ivr-hold-assistant
 */

import { getJobContext } from '@livekit/agents';
import { flagOn, type Env } from '../../config/env-flag.js';
import { registerDtmfSender, type DtmfSendResult } from '../../tools/registry/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { recordSessionAssistantUpdate } from './frontier-voice-runtime.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';

const log = createLogger({ module: 'IvrHoldAssistant' });

export function ivrHoldAssistantOn(env: Env = process.env): boolean {
  return flagOn('IVR_HOLD_ASSISTANT', env);
}

const DTMF_CODE_MAP: Record<string, number> = {
  '0': 0,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  '*': 10,
  '#': 11,
  A: 12,
  B: 13,
  C: 14,
  D: 15,
};

const MAX_DTMF_DIGITS = 24;
const DEFAULT_INTER_DIGIT_MS = 220;
const WAIT_PAUSE_MS = 500;

export interface DtmfPublisher {
  readonly publishDtmf: (code: number, digit: string) => Promise<void>;
}

const sleep = async (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Send a sequence of DTMF tones (`0-9`, `*`, `#`, `A-D`, and `w` for a 500ms pause).
 * Returns the exact sanitized digits sent or a failure reason.
 */
export async function sendDtmfSequence(
  publisher: DtmfPublisher,
  rawDigits: string,
  interDigitMs = DEFAULT_INTER_DIGIT_MS
): Promise<DtmfSendResult> {
  const cleaned = rawDigits.toUpperCase().replace(/[\s\-(),]/g, '');
  if (!cleaned) return { sent: false, reason: 'empty_digits' };
  if (cleaned.length > MAX_DTMF_DIGITS) return { sent: false, reason: 'too_many_digits' };

  const sentChars: string[] = [];
  for (const ch of cleaned) {
    if (ch === 'W') {
      // eslint-disable-next-line no-await-in-loop -- sequential tone timing
      await sleep(interDigitMs > 0 ? WAIT_PAUSE_MS : 0);
      continue;
    }
    const code = DTMF_CODE_MAP[ch];
    if (code === undefined) return { sent: false, reason: `invalid_digit:${ch}` };
    // eslint-disable-next-line no-await-in-loop -- sequential RFC-4733 DTMF tones
    await publisher.publishDtmf(code, ch);
    sentChars.push(ch);
    if (interDigitMs > 0) {
      // eslint-disable-next-line no-await-in-loop -- inter-digit gap for IVR recognition
      await sleep(interDigitMs);
    }
  }
  return { sent: true, digitsSent: sentChars.join('') };
}

export type HoldAssistantState = 'idle' | 'ivr_menu' | 'on_hold' | 'human_rep_connected';

export interface HoldTransitionEvent {
  readonly previous: HoldAssistantState;
  readonly current: HoldAssistantState;
  readonly transcript: string;
  readonly holdDurationMs: number;
}

const IVR_MENU_RE =
  /\b(press\s+(?:one|two|three|four|five|six|seven|eight|nine|zero|\d|star|pound)|for\s+\w+\s+press|dial\s+the\s+extension|main\s+menu|enter\s+your\s+(?:account|pin|zip|member))\b/i;

const HOLD_QUEUE_RE =
  /\b(please\s+(?:hold|continue\s+to\s+hold|stay\s+on\s+the\s+line)|your\s+call\s+is\s+(?:very\s+)?important|estimated\s+wait\s+time|next\s+available\s+(?:representative|agent)|all\s+(?:representatives|agents|operators)\s+are\s+(?:currently\s+)?busy|thank\s+you\s+for\s+your\s+patience)\b/i;

const HUMAN_PICKUP_RE =
  /\b((?:thanks|thank\s+you)\s+for\s+(?:holding|waiting)(?:[,.]|\s+(?:this\s+is|my\s+name\s+is|how\s+can))|this\s+is\s+[A-Z][a-z]+(?:\s+speaking)?|my\s+name\s+is\s+[A-Z][a-z]+|how\s+(?:can|may)\s+i\s+(?:help|assist)\s+you\s+today)\b/i;

export interface HoldAssistantMonitor {
  readonly state: () => HoldAssistantState;
  readonly observeTranscript: (transcript: string, nowMs?: number) => HoldTransitionEvent | null;
}

/**
 * Stateful IVR & hold-queue monitor. Classifies incoming call audio transcripts into
 * `ivr_menu`, `on_hold`, and `human_rep_connected` so Ferni stays quiet on hold music
 * and immediately alerts the owner the moment a live human answers.
 */
export function createHoldAssistantMonitor(opts?: {
  readonly onTransition?: (event: HoldTransitionEvent) => void;
}): HoldAssistantMonitor {
  let current: HoldAssistantState = 'idle';
  let holdStartedAt: number | null = null;

  const transition = (
    next: HoldAssistantState,
    transcript: string,
    nowMs: number
  ): HoldTransitionEvent | null => {
    if (next === current) return null;
    const previous = current;
    const holdDurationMs =
      next === 'human_rep_connected' && holdStartedAt !== null
        ? Math.max(0, nowMs - holdStartedAt)
        : 0;
    if (next === 'on_hold' && holdStartedAt === null) holdStartedAt = nowMs;
    if (next === 'human_rep_connected') holdStartedAt = null;
    current = next;
    const ev: HoldTransitionEvent = { previous, current: next, transcript, holdDurationMs };
    opts?.onTransition?.(ev);
    return ev;
  };

  return {
    state: () => current,
    observeTranscript: (transcript: string, nowMs = Date.now()): HoldTransitionEvent | null => {
      const clean = transcript.trim();
      if (!clean) return null;
      if ((current === 'on_hold' || current === 'ivr_menu') && HUMAN_PICKUP_RE.test(clean)) {
        return transition('human_rep_connected', clean, nowMs);
      }
      if (HOLD_QUEUE_RE.test(clean)) {
        return transition('on_hold', clean, nowMs);
      }
      if (IVR_MENU_RE.test(clean)) {
        return transition('ivr_menu', clean, nowMs);
      }
      return null;
    },
  };
}

function resolveJobDtmfPublisher(): DtmfPublisher | null {
  try {
    const ctx = getJobContext() as {
      room?: { localParticipant?: { publishDtmf?: unknown } };
    };
    const lp = ctx.room?.localParticipant;
    if (lp && typeof lp.publishDtmf === 'function') {
      return lp as DtmfPublisher;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Attach live DTMF keypad port + IVR/hold-pickup monitor to a live call session.
 * Zero-cost no-op when `IVR_HOLD_ASSISTANT` is off.
 */
export function installIvrHoldAssistant(
  input: LiveCallBehaviorsInput,
  env: Env = process.env,
  publisherOverride?: DtmfPublisher
): (() => void) | null {
  if (!ivrHoldAssistantOn(env)) return null;
  const { sessionId, sessionWithEvents, sessionEventHandlers, cleanupFunctions } = input;

  const unregisterDtmf = registerDtmfSender(sessionId, async (digits) => {
    const publisher = publisherOverride ?? resolveJobDtmfPublisher();
    if (!publisher) return { sent: false, reason: 'dtmf_publisher_unavailable' };
    const res = await sendDtmfSequence(publisher, digits);
    log.info(
      { sessionId, sent: res.sent, length: res.digitsSent?.length ?? 0 },
      'IVR_DTMF_SEQUENCE'
    );
    return res;
  });

  const monitor = createHoldAssistantMonitor({
    onTransition: (ev) => {
      log.info(
        { sessionId, from: ev.previous, to: ev.current, holdDurationMs: ev.holdDurationMs },
        'IVR_HOLD_TRANSITION'
      );
      if (ev.current === 'on_hold') {
        recordSessionAssistantUpdate(
          sessionId,
          'You are currently on hold / in an automated queue — stay quiet while hold music plays and wait for a live human representative.'
        );
      } else if (ev.current === 'human_rep_connected') {
        const secs = Math.round(ev.holdDurationMs / 1000);
        recordSessionAssistantUpdate(
          sessionId,
          `A live human representative just picked up after ${secs}s on hold: "${ev.transcript.slice(0, 140)}". Respond warmly and handle the request now.`
        );
      }
    },
  });

  const onTranscript = (ev: unknown): void => {
    const rec = ev as { transcript?: unknown; isFinal?: unknown } | undefined;
    if (rec?.isFinal === false) return;
    if (typeof rec?.transcript === 'string') {
      monitor.observeTranscript(rec.transcript);
    }
  };
  sessionWithEvents.on?.('user_input_transcribed', onTranscript);
  sessionEventHandlers.push({ event: 'user_input_transcribed', handler: onTranscript });
  cleanupFunctions.push(unregisterDtmf);
  return unregisterDtmf;
}
