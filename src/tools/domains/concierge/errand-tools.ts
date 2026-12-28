/**
 * Errands from a call (`ERRANDS`, docs/plans/2026-12-28-errands-end-to-end.md).
 * While the flag is on, the concierge booking tools start an errand: Ferni
 * searches for places, keeps them on a durable errand and asks the owner
 * before anyone is called. `answerErrand` takes the owner's yes or no to the
 * errand's open question, or stops the errand. Only the verified owner may
 * answer. A yes goes through the spoken read-back (`errandAnswerConfirm`,
 * outbound-gate.ts) and acts only on the exact question that was read back. Nothing here calls or texts
 * anyone: the worker's outbox drain does, under its own gates.
 *
 * @module tools/domains/concierge/errand-tools
 */

import { z } from 'zod';
import { errandsEnabled } from '../../../config/errands-flag.js';
import { toE164 } from '../../../memory/index.js';
import { discoverBusinesses } from '../../../services/concierge/index.js';
import type { ConciergeDomain, DiscoveredBusiness } from '../../../services/concierge/types.js';
import {
  answerErrand,
  cancelErrand,
  openQuestion,
  questionWords,
  startErrand,
  type ErrandKind,
  type ErrandStore,
  type NewCandidate,
  type OwnerAnswer,
  type SignalOutcome,
} from '../../../services/errands/index.js';
import { userTimeZone } from '../../../utils/caller-time-zone.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { defineTool } from '../../ports/tool-factory.js';
import { liveSessionIdOf } from '../../registry/live-session.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import type { ConfirmSpec } from '../communication/outreach/outreach-confirm.js';
import { ownerKnown } from '../communication/outreach/outreach-confirm.js';

const log = createLogger({ module: 'errand-tools' });

/** The most places one errand keeps; the rules try them one at a time. */
const MAX_PLACES = 5;
const FALLBACK_ZONE = 'America/New_York';

const ERRANDS_UNAVAILABLE =
  "I can't keep track of that for you right now, so I haven't started anything or called anyone.";
const NOTHING_WAITING = "There's nothing I'm waiting on you to answer about an errand.";
const NOTHING_OPEN = "There's no errand I'm running for you right now.";
const NOT_OWNER =
  "I can only change an errand when I know I'm talking with you, so I haven't changed anything.";
const FOUND_NONE =
  "I couldn't find a place to try for that, so I haven't called anyone. Want to try another area?";

const KIND_FOR: Readonly<Partial<Record<ConciergeDomain, ErrandKind>>> = {
  healthcare: 'appointment',
  restaurant: 'reservation',
  local_service: 'inquiry',
};

/** The store, from the call process (agents/voice-agent-entry/errand-store-register.ts). */
let storeOf: (() => ErrandStore | null) | null = null;

/** Set by the call process; until it is, every errand tool says it can't. */
export function registerErrandStore(get: (() => ErrandStore | null) | null): void {
  storeOf = get;
}

async function errandStore(): Promise<ErrandStore | null> {
  return storeOf ? storeOf() : null;
}

/** A found place as a candidate, or null without a dialable number. */
function toCandidate(b: DiscoveredBusiness): NewCandidate | null {
  const phone = b.phone ? toE164(b.phone) : null;
  if (!phone) return null;
  const rating = b.rating ? `rated ${b.rating}` : 'no rating yet';
  return { placeId: b.placeId, name: b.name, phone, why: `${rating}, ${b.address}` };
}

/** What Ferni says after starting one. Names the places and never claims a call. */
function startedWords(out: SignalOutcome): string {
  if (out.type !== 'saved') return ERRANDS_UNAVAILABLE;
  const { errand } = out;
  if (errand.state === 'failed') return FOUND_NONE;
  const names = errand.candidates.map((c) => c.name).join(', ');
  const n = errand.candidates.length;
  const found = `I found ${n} ${n === 1 ? 'place' : 'places'} to try: ${names}. I haven't called anyone yet.`;
  if (errand.pending) {
    const ask = questionWords(errand, errand.pending);
    return `${found} Ask them if they want you to ${ask}. If they say yes, use answerErrand with the answer yes.`;
  }
  return `${found} I'm checking which of them take calls first, and I'll ask before I call anyone.`;
}

export interface StartErrandInput {
  readonly domain: ConciergeDomain;
  readonly goal: string;
  readonly location: string;
  readonly keyword?: string;
  readonly partySize?: number;
  readonly prefs?: readonly string[];
}

/** Starts an errand from a concierge booking ask: search, keep the places, ask first. */
export async function startErrandFromCall(
  ctx: ToolContext,
  opts: unknown,
  input: StartErrandInput
): Promise<string> {
  const store = await errandStore();
  if (!store) return ERRANDS_UNAVAILABLE;
  try {
    const found = await discoverBusinesses({
      domain: input.domain,
      location: input.location,
      ...(input.keyword ? { keyword: input.keyword } : {}),
      limit: MAX_PLACES * 2,
    });
    const places = found.flatMap((b) => toCandidate(b) ?? []).slice(0, MAX_PLACES);
    const sessionId = liveSessionIdOf(opts) ?? ctx.sessionId;
    const zone = userTimeZone({ sessionId, userId: ctx.userId });
    if (!zone) log.warn({ domain: input.domain }, 'ERRAND_START_NO_ZONE');
    const out = await startErrand(
      { store },
      {
        userId: ctx.userId,
        kind: KIND_FOR[input.domain] ?? 'custom',
        goal: input.goal,
        zone: zone ?? FALLBACK_ZONE,
        constraints: {
          prefs: input.prefs ?? [],
          ...(input.partySize ? { partySize: input.partySize } : {}),
        },
        env: process.env.NODE_ENV ?? 'development',
      },
      places
    );
    log.info({ outcome: out.type, places: places.length }, 'ERRAND_STARTED');
    return startedWords(out);
  } catch (error) {
    log.error({ error: String(error), domain: input.domain }, 'ERRAND_START_FAILED');
    return ERRANDS_UNAVAILABLE;
  }
}

function answeredWords(answer: OwnerAnswer | 'cancel', out: SignalOutcome): string {
  if (out.type === 'missing' || out.type === 'conflict') return ERRANDS_UNAVAILABLE;
  if (out.type === 'ignored') return NOTHING_WAITING;
  if (answer === 'cancel') return "Okay, I've stopped that errand. I won't call anyone about it.";
  if (answer === 'no') return "Okay, I won't do that. I'll tell you what I try next.";
  return "Okay. I'll take it from here and let you know how it goes.";
}

/** The question changed after it was read back: say what is open now, and do nothing. */
const changedWords = (words: string): string =>
  `That changed before I could act on it, so I haven't done anything. What's open now: should I ${words}?`;

/** Reads back the open question before a yes counts (outbound-gate.ts). */
export const errandAnswerConfirm: ConfirmSpec = {
  applies: (args) => args.answer === 'yes',
  prepare: async (args, userId) => {
    const store = await errandStore();
    const id = typeof args.errandId === 'string' ? args.errandId : undefined;
    const open = store ? await openQuestion(store, userId, id) : null;
    if (!open) return NOTHING_WAITING;
    // Pin the question itself: the yes answers what was read back and nothing that replaced it.
    const pinned = { ...args, errandId: open.errand.id, questionId: open.question.id };
    return { args: pinned, readBack: open.words };
  },
};

const answerErrandDef: ToolDefinition = {
  id: 'answerErrand',
  name: 'Answer Errand',
  description: "Record the owner's yes, no or cancel to the errand question Ferni asked",
  domain: 'concierge',
  tags: ['errand', 'booking', 'outreach'],

  create: (ctx: ToolContext): Tool =>
    defineTool({
      description:
        "Use when the user answers your question about an errand you're running for them (calling places to book or ask something), or asks you to stop it. Relay the result exactly.",
      parameters: z.object({
        answer: z
          .enum(['yes', 'no', 'cancel'])
          .describe('yes to go ahead, no to skip it, cancel to stop the errand'),
        errandId: z.string().optional().describe('Leave out: the open question is used'),
        questionId: z.string().optional().describe('Leave out: set when it is read back'),
      }),
      execute: async (args, opts) => {
        const store = await errandStore();
        if (!store) return ERRANDS_UNAVAILABLE;
        try {
          const { session } = opts.ctx;
          const owner = typeof session === 'object' && session !== null && ownerKnown(session);
          // Only the verified owner changes an errand: a yes, a no or a stop.
          if (!owner) return NOT_OWNER;
          if (args.answer === 'cancel') {
            const out = await cancelErrand({ store }, ctx.userId, args.errandId);
            log.info({ answer: 'cancel', outcome: out?.type ?? 'none' }, 'ERRAND_ANSWERED');
            return out ? answeredWords('cancel', out) : NOTHING_OPEN;
          }
          const open = await openQuestion(store, ctx.userId, args.errandId);
          if (!open) return NOTHING_WAITING;
          // A yes runs only on the question its read-back pinned (errandAnswerConfirm).
          if (args.answer === 'yes' && args.questionId !== open.question.id) {
            log.info({ pinned: Boolean(args.questionId) }, 'ERRAND_YES_QUESTION_CHANGED');
            return changedWords(open.words);
          }
          const out = await answerErrand({ store }, open, args.answer, true);
          log.info({ answer: args.answer, outcome: out.type }, 'ERRAND_ANSWERED');
          return answeredWords(args.answer, out);
        } catch (error) {
          log.error({ error: String(error) }, 'ERRAND_ANSWER_FAILED');
          return { success: false, error: ERRANDS_UNAVAILABLE };
        }
      },
    }),
};

/** The errand tools, only while ERRANDS is on. */
export function errandToolDefinitions(): ToolDefinition[] {
  return errandsEnabled() ? [answerErrandDef] : [];
}
