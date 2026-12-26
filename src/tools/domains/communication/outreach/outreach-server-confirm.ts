/**
 * OUTREACH_SERVER_CONFIRM's half of the outbound confirm gate (outreach-confirm.ts):
 * the caller's yes sends the read-back from the server, and sibling tools share
 * one read-back (outreach-confirm-family.ts says who counts as the same action).
 *
 * outreach-confirm.ts owns the session log and the yes judgement and passes
 * them in (ConfirmGate), so this module never imports it at run time.
 *
 * @module tools/domains/communication/outreach/outreach-server-confirm
 */

import { isDeepStrictEqual } from 'node:util';
import { getLogger } from '../../../../utils/safe-logger.js';
import { isSyntheticUserId } from '../../../../utils/synthetic-user.js';
import {
  dropConfirmThread,
  openConfirmThread,
  outcomeOf,
  sentConfirmThread,
} from './confirm-thread.js';
import { forgetAsks, previewAllowed, unconfirmedReply } from './consent-loop.js';
import {
  alreadyPlacedReply,
  failedNote,
  familyOf,
  isKin,
  keepAnswerOn,
  notSentYetReply,
  resultNote,
  SERVER_CONFIRM_SETTLE_MS,
  stillWaitingReply,
  targetOf,
  underwayNote,
  type Family,
  type Target,
} from './outreach-confirm-family.js';
import type {
  ConfirmEvent,
  ConfirmSpec,
  ConfirmState,
  PendingAction,
  Planned,
  SessionLog,
} from './outreach-confirm.js';

const log = getLogger();

/** What the gate lends this module: its yes judgement, owner check and markers. */
export interface ConfirmGate {
  confirmationState: (pending: PendingAction, events: ConfirmEvent[], now: number) => ConfirmState;
  /** confirmationState once Ferni's turns are classified and the consent judge has read it. */
  judge: (pending: PendingAction, events: ConfirmEvent[]) => Promise<ConfirmState>;
  ownerKnown: (session: object) => boolean;
  isClearNo: (text: string) => boolean;
  /** The owner's first names from the call's user data, so a yes may address them (PendingAction.owner). */
  ownerFirstNames: (opts: unknown) => string[];
  windowMs: number;
  planOnly: symbol;
  planned: symbol;
}

/** Take the stored action, so nothing can send it twice, and send it as read back. */
async function sendTaken(
  gate: ConfirmGate,
  entry: SessionLog,
  pending: PendingAction,
  send: () => Promise<unknown>
): Promise<unknown> {
  entry.pending = undefined;
  forgetAsks(entry, pending); // the next request for it starts afresh
  clearTimeout(entry.settle);
  entry.settle = undefined;
  const { server } = pending;
  const sent = server && { ...server, expiresAt: Date.now() + gate.windowMs };
  entry.sent = sent || undefined;
  const result = sentConfirmThread(pending, send());
  // A send that failed is not "already placed": the caller may ask again.
  const forget = (): void => {
    if (entry.sent === sent) entry.sent = undefined;
  };
  void result.then((r) => outcomeOf(r) === 'failed' && forget(), forget);
  return result;
}

/**
 * OUTREACH_SERVER_CONFIRM: a final that confirms the read-back sends it once
 * the caller has been quiet for SERVER_CONFIRM_SETTLE_MS, judged again then.
 * CONFIRM_KEEP_ANSWER: a final that isn't a yes YET (Ferni's read-back still being classified)
 * is judged again once it is, and a yes then starts the same wait (prod 12-23, 12-26: the yes
 * came first, so nothing ever started, and no call went out).
 */
export function settleThenSend(gate: ConfirmGate, session: object, entry: SessionLog): void {
  clearTimeout(entry.settle);
  entry.settle = undefined;
  const { pending } = entry;
  if (!pending?.server) return;
  const state = gate.confirmationState(pending, entry.events, Date.now());
  if (state === 'confirmed') armSettle(gate, session, entry, pending);
  else if (state === 'unclear' && keepAnswerOn()) void settleWhenJudged(gate, session, entry);
}

/** CONFIRM_KEEP_ANSWER: the answer judged once Ferni's turns are classified, then the same wait. */
async function settleWhenJudged(gate: ConfirmGate, session: object, entry: SessionLog) {
  const { pending, seq } = entry;
  if (!pending) return;
  const state = await gate.judge(pending, entry.events);
  // A later owner final or tool output has its own say; a yes it confirms starts its own wait.
  const moved = entry.events.some((e) => e.seq > seq && e.kind !== 'agent');
  if (entry.pending !== pending || entry.settle || moved || state !== 'confirmed') return;
  log.info({ toolId: pending.toolId }, 'CONFIRM_KEEP_ANSWER: a yes once judged, waiting to send');
  armSettle(gate, session, entry, pending);
}

/** Sends the stored action once the caller has been quiet, if it is still confirmed then. */
function armSettle(
  gate: ConfirmGate,
  session: object,
  entry: SessionLog,
  pending: PendingAction
): void {
  const { confirmationState } = gate;
  const { server } = pending;
  if (!server) return;
  entry.settle = setTimeout(() => {
    entry.settle = undefined;
    // A later final ("Call Bob instead"), another tool's output, a no or expiry voids it.
    if (entry.pending !== pending) return;
    if (confirmationState(pending, entry.events, Date.now()) !== 'confirmed') return;
    if (!gate.ownerKnown(session) || isSyntheticUserId(pending.userId)) {
      log.warn(
        { toolId: server.toolId },
        'OUTREACH_SERVER_CONFIRM: owner not proven, nothing sent'
      );
      return;
    }
    log.info({ toolId: server.toolId }, 'OUTREACH_SERVER_CONFIRM: caller said yes, sending');
    entry.note?.(underwayNote(server.toolId, server.readBack));
    const failed = (why: unknown): void => {
      log.warn({ toolId: server.toolId }, 'OUTREACH_SERVER_CONFIRM: the send failed');
      entry.note?.(failedNote(server.toolId, server.readBack, why));
    };
    void sendTaken(gate, entry, pending, server.send).then((result) => {
      if (outcomeOf(result) === 'failed') failed(result);
      else entry.note?.(resultNote(server.toolId, result));
    }, failed);
  }, SERVER_CONFIRM_SETTLE_MS);
}

export type Execute = (a: unknown, o?: unknown) => Promise<unknown>;

/** One call of a gated tool, with OUTREACH_SERVER_CONFIRM on. */
export interface FamilyCall {
  gate: ConfirmGate;
  toolId: string;
  spec: ConfirmSpec;
  execute: Execute;
  session: object;
  entry: SessionLog;
  args: Record<string, unknown>;
  opts: unknown;
  callId: string;
  userId: string;
}

/** Whether the caller said no to this read-back since it was stored. */
function saidNoTo(gate: ConfirmGate, entry: SessionLog, pending: PendingAction): boolean {
  return entry.events.some(
    (e) => e.seq > pending.createdSeq && e.kind === 'caller' && gate.isClearNo(e.text)
  );
}

/** "Already placed", when this person was just reached by this tool or a sibling. */
function placedAnswer(c: FamilyCall, family: Family | undefined, target: Target): unknown {
  const { sent } = c.entry;
  if (!sent || Date.now() > sent.expiresAt || !isKin(sent, c.toolId, family, target)) return;
  log.info({ toolId: c.toolId }, 'OUTREACH_SERVER_CONFIRM: already placed, nothing sent');
  return alreadyPlacedReply(sent.readBack);
}

/** What was sent or still waits for this person, by this tool or a sibling; undefined: neither. */
function familyAnswer(c: FamilyCall, family: Family | undefined, target: Target): unknown {
  const { gate } = c;
  const { pending } = c.entry;
  const now = Date.now();
  const placed = placedAnswer(c, family, target);
  if (placed !== undefined) return placed;
  if (!pending || pending.userId !== c.userId) return undefined;
  const kin = pending.server !== undefined && isKin(pending.server, c.toolId, family, target);
  if (gate.confirmationState(pending, c.entry.events, now) === 'confirmed') {
    if (pending.toolId !== c.toolId && !kin) return undefined;
    log.info({ toolId: c.toolId }, 'OUTREACH_CONFIRM: caller said yes, sending');
    const send = pending.server?.send ?? (async () => c.execute(pending.args, c.opts));
    return sendTaken(gate, c.entry, pending, send);
  }
  if (!kin || !pending.server || saidNoTo(gate, c.entry, pending) || now > pending.expiresAt)
    return undefined;
  // The same action for the same person: read it again, and judge the answer to this reading.
  Object.assign(pending, {
    callId: c.callId,
    createdSeq: c.entry.seq,
    expiresAt: now + gate.windowMs,
  });
  log.info({ toolId: c.toolId }, 'OUTREACH_SERVER_CONFIRM: kept the stored read-back');
  return stillWaitingReply(pending.server.readBack, pending.toolId);
}

/**
 * CONFIRM_KEEP_ANSWER: a repeat call for the stored action judges the owner's answer to its
 * read-back first, waiting for Ferni's turns to be classified and for the consent judge, and
 * never restarts the window over it (prod 12-23, 12-26: a yes, then "kept the stored read-back",
 * and no call). A yes places it only if this call asks for the same thing: a sibling for the same
 * person, or the same tool with the same arguments or, once prepared (`readBack`), the very
 * read-back the owner heard. Otherwise as with the flag off (consent-loop.ts): one short question,
 * a cancel on a no or a second unclear answer, a fresh read-back when anything else changed.
 */
async function judgedAnswer(
  c: FamilyCall,
  family: Family | undefined,
  target: Target,
  readBack?: string
): Promise<unknown> {
  const { entry } = c;
  const { pending } = entry;
  const placed = placedAnswer(c, family, target);
  if (placed !== undefined) return placed;
  if (!pending?.server || pending.userId !== c.userId) return undefined;
  if (!isKin(pending.server, c.toolId, family, target)) return undefined;
  const state = await c.gate.judge(pending, entry.events);
  // The server's own send (a settled yes) or another call took it while the judge read it.
  if (entry.pending !== pending)
    return placedAnswer(c, family, target) ?? 'Nothing more to do here: that was already handled.';
  const same =
    pending.toolId !== c.toolId ||
    isDeepStrictEqual(pending.requested, c.args) ||
    readBack === pending.readBack;
  log.info({ toolId: c.toolId, state, same }, 'CONFIRM_KEEP_ANSWER: answer judged first');
  if (state === 'confirmed') {
    if (!same) return undefined; // read back what this call asks for instead
    log.info({ toolId: c.toolId }, 'OUTREACH_CONFIRM: caller said yes, sending');
    return sendTaken(c.gate, entry, pending, pending.server.send);
  }
  const expiresAt = Date.now() + c.gate.windowMs;
  return unconfirmedReply(entry, pending, state, { callId: c.callId, same: true, expiresAt });
}

/** The gate with OUTREACH_SERVER_CONFIRM on: siblings share one read-back (outreach-confirm-family.ts). */
export async function gateInFamily(c: FamilyCall): Promise<unknown> {
  const { gate } = c;
  const keep = keepAnswerOn();
  const answer = async (
    family: Family | undefined,
    target: Target,
    readBack?: string
  ): Promise<unknown> =>
    keep
      ? judgedAnswer(c, family, target, readBack)
      : Promise.resolve(familyAnswer(c, family, target));
  const early = await answer(familyOf(c.toolId, c.args), targetOf(c.args));
  if (early !== undefined) return early;
  const prepared = await c.spec.prepare(
    c.args,
    c.userId,
    async (a) => c.execute({ ...a, [gate.planOnly]: true }, c.opts),
    c.session
  );
  if (typeof prepared === 'string') return prepared;
  const planned = (prepared.args as Record<symbol, unknown>)[gate.planned] as Planned | undefined;
  const family = familyOf(c.toolId, prepared.args);
  const target = targetOf(prepared.args, planned?.to);
  // The resolved number may match where the name didn't, and a yes may have landed meanwhile.
  const { readBack } = prepared;
  const late = await answer(family, target, readBack);
  if (late !== undefined) return late;
  const { entry } = c;
  if (keep) {
    // At most two read-backs of one action per request, as with the flag off (consent-loop.ts).
    const enough = previewAllowed(entry, { toolId: c.toolId, args: prepared.args, readBack });
    if (enough !== undefined) return enough;
    entry.closed = undefined;
  }
  if (entry.pending) dropConfirmThread(entry.pending); // replaced, never sent
  const send = async (): Promise<unknown> => c.execute(prepared.args, c.opts);
  entry.pending = {
    toolId: c.toolId,
    userId: c.userId,
    spec: c.spec,
    readBack,
    args: prepared.args,
    requested: c.args,
    callId: c.callId,
    createdSeq: entry.seq,
    expiresAt: Date.now() + gate.windowMs,
    server: { toolId: c.toolId, family, target, readBack, send },
    owner: gate.ownerFirstNames(c.opts),
  };
  openConfirmThread(entry.pending, {
    userId: c.userId,
    toolId: c.toolId,
    args: prepared.args,
    planned,
    ownerVerified: gate.ownerKnown(c.session),
  });
  log.info({ toolId: c.toolId }, 'OUTREACH_CONFIRM: preview stored, waiting for caller');
  return notSentYetReply(c.toolId, readBack, prepared.aside);
}
