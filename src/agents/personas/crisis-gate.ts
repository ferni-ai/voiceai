/**
 * Crisis gate for the live voice reply.
 *
 * Every persona reply goes through PersonaVoiceAgent.llmNode. Before the LLM is
 * asked, the crisis guard's patterns decide instantly:
 *   replace — speak the crisis script instead of the model's reply
 *   guide   — add crisis guidance to this request (buildCrisisGuidance)
 *   pass    — nothing to do
 *
 * The semantic classifier (services/safety/crisis-classifier.ts) starts at the
 * same moment, in parallel with the LLM. While its verdict is pending the
 * reply stream is held, not spoken; when it escalates the decision, the held
 * reply is dropped and the caller hears the script, or a reply regenerated
 * with guidance. Both take about the same time to first output, so a turn
 * without risk waits at most the difference.
 *
 * CRISIS_GUARD_MODE (crisis-shadow.ts) turns the gate off or to shadow;
 * CRISIS_CLASSIFIER_MODE governs the classifier stage. Logs carry the
 * decision, never the caller's words.
 */

import type { llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import {
  agreementOutcome,
  resolveCrisisAgreementGate,
  SOFT_CRISIS_CHECK,
} from '../../services/safety/crisis-agreement.js';
import {
  adjudicatedCheckin,
  resolveCrisisAdjudicatorMode,
  shadowAdjudication,
  startCrisisAdjudicator,
} from '../../services/safety/crisis-adjudicator.js';
import {
  startCrisisClassifier,
  turnVerdicts,
  type CrisisGenerateFn,
  type CrisisVerdict,
} from '../../services/safety/crisis-classifier.js';
import {
  crisisRiskNoted,
  crisisRiskThisCall,
  noteCrisisRisk,
  notePatternRisk,
} from '../../services/safety/crisis-call-risk.js';
import { withoutCrisisHeldNotes } from '../multi-agent/recall-note.js';
import {
  afterCheckLoneRead,
  readersAgree,
  noteConfirmedRisk,
} from '../../services/safety/crisis-confirmed-risk.js';
import { secondReadOf } from '../../services/safety/crisis-second-read-turn.js';
import {
  GROUNDED_LIGHT_TOUCH,
  groundedPriorRisk,
  groundedRelease,
} from '../../services/safety/crisis-grounded-release.js';
import {
  SCREEN_GENTLE_OFFER,
  screenAnswer,
  screenIdeation,
  withScreenPositive,
  screenReply,
} from '../../services/safety/crisis-grounded-screen.js';
import { transferRequestIsEveryday } from '../../services/safety/crisis-transfer-request.js';
import { startWhoRead } from '../../services/safety/crisis-who.js'; // THIRD_PARTY_SELF_HARM
import {
  callRiskBeforeTurn,
  loneImminentGoodbye,
} from '../../services/safety/crisis-lone-imminent.js';
import { noteCrisisReleased, noteReplyGateTurn } from '../../utils/crisis-memory-hold.js';
import { createLogger } from '../../utils/safe-logger.js';
import { scriptRead, scriptReply, type ScriptRead } from './crisis-script-imminent.js';
import { withCrisisToolLine } from './crisis-tool-line.js';
import {
  checkin,
  guideLineOf,
  logLoneImminentShadow,
  mainOf,
  payingOwedLine,
  shadowGrade,
  withAbuseOnCall,
  withGuidedLine,
} from '../../services/safety/index.js';
import { applyClassifierVerdict, type CrisisDetectionResult } from '../safety/crisis-guard.js';
import {
  resolveCrisisGuardMode,
  toGuardVoiceEmotion,
  type ProsodyEmotionLike,
} from '../safety/crisis-shadow.js';
import { replyOpenedBySound } from '../integrations/turn-opening-sound.js';
import type { ReplyLane } from '../model-provider/lane-request.js';
import { noteCrisisVerdictPending, signalGateDecisions } from '../safety/crisis-gate-signal.js';
import { holdCommitmentInvite } from './commitment-invite.js';
import { withoutListenOffer } from './listen-offer.js';
import { withInviteReplyCheck } from './commitment-invite-reply.js';
import {
  crisisGuide,
  decisionFor,
  raisedTo,
  type CrisisGateDecision,
  type GuideDecision,
} from './crisis-gate-decision.js';
import { gateEnds, gateEscalation } from './crisis-gate-failure.js';
import { holdFor } from './crisis-gate-hold.js';
import { callerWords, callTranscript, crisisScriptFor, sessionScope } from './crisis-gate-words.js';
import { gateTurnReadsOn, withTurnReads } from './crisis-gate-turn-reads.js';
import { withHeldRead } from './crisis-read-joined-turn.js';
import { getDeliberator } from './deliberation.js';
import { brightOpenerInvited } from './ferni-playful.js';
import { noteTurn } from './move-log.js';
import { withTrailingCallerTurn } from './caller-turn.js';
import { firstNameOf, withLeadInGate, withNameGate, type HistoryItem } from './name-gate.js';
import { withoutPastLeadIns, withToolLeadIn } from './tool-lead-in.js';
import { withLookupBridge } from './lookup-bridge.js';
import { tapToolCalls, withTurnReminder } from './turn-request.js';
import { withTurnStyleReminder } from './turn-style.js';
import { burstAllowed, type BurstPermit } from './vocal-bursts.js';

const log = createLogger({ module: 'CrisisGate' });

export { decisionFor, type CrisisGateDecision } from './crisis-gate-decision.js';

export interface CrisisGateTurn {
  /** What the patterns decided, before the LLM is asked. */
  decision: CrisisGateDecision;
  /** A stronger decision from the classifier, or null; absent when it cannot escalate. */
  escalation: Promise<CrisisGateDecision | null> | null;
  /** The caller went quiet after a release: this reply asks the direct question again. */
  reask?: boolean;
  read?: Promise<ScriptRead>; // CRISIS_SCRIPT_IMMINENT_READ: a scripted turn's read
  ends?: Promise<boolean>; // CRISIS_TIMEOUT_CHECKIN: a guided reply still gets the check-in's end
}

type Chunk = llm.ChatChunk | string | object;

const guide = (guidance: string): CrisisGateDecision => ({ action: 'guide', guidance });
/** What a classifier read is given: the caller's words and the Ferni line they answer. */
const turnWords = ({ latest, earlier, companion }: ReturnType<typeof callerWords>) => ({
  latest,
  earlier,
  companion,
});

/** The stepped-down read of an imminent turn is still a crisis read; an after-check ease is not. */
const easedGuide = (
  eased: { guidance: string; crisis?: CrisisDetectionResult },
  latest: string | undefined
): GuideDecision =>
  crisisGuide(eased.guidance, eased.crisis && guideLineOf(eased.crisis, false, latest));

export interface CrisisGateOptions {
  env?: Record<string, string | undefined>;
  /** The classifier's model call. */
  generate?: CrisisGenerateFn;
  /** The adjudicator's model call. */
  adjudicate?: CrisisGenerateFn;
  /** The grounded release's model calls (crisis-grounded-release.ts). */
  groundedReads?: readonly CrisisGenerateFn[];
  /** CRISIS_READ_JOINED_TURN: a held line's read waits for this once the patterns pass. True
   * reads it; false: a newer request or the commit reads (crisis-read-joined-turn.ts). */
  readAfter?: () => Promise<boolean> | null;
  noReply?: boolean; // the joined commit's read (crisis-read-joined-turn.ts): no reply, no grade
}

const SOFT_GUIDE: CrisisGateDecision = { action: 'guide', guidance: SOFT_CRISIS_CHECK };

/** This reply's crisis handling, from the request about to go to the LLM; null when the gate is
 * off or in shadow, or there are no caller words. */
export function startCrisisGate(
  chatCtx: llm.ChatContext,
  userData: unknown,
  options: CrisisGateOptions = {}
): CrisisGateTurn | null {
  const { env = process.env, generate } = options;
  if (resolveCrisisGuardMode(env) !== 'live') return null;
  const { latest, earlier, companion, ferni } = callerWords(chatCtx);
  if (!latest) return null;
  // CRISIS_GATE_TURN_READS: only the classifier read, and the reads it is weighed with, get the
  // whole turn; patterns and every other decision keep the latest line, so none can be lower.
  const turnReads = gateTurnReadsOn(env);

  const call = sessionScope(userData);
  const voice = gateVoice(userData);
  const found = withAbuseOnCall(call, latest, voice, { recentMessages: earlier, env, companion });
  // The answer to a grounded release's direct question: not a clear no is a gentle 988 offer,
  // or crisis guidance when the answer carries risk content (crisis-grounded-screen.ts).
  const screen = screenAnswer(sessionScope(userData), { latest, companion, ferni });
  const gentle = screen === 'positive' && !screenIdeation(found, latest);
  const detection = screen === 'positive' && !gentle ? withScreenPositive(found) : found;
  const reask = screen === 'reask';
  const decision = gentle ? guide(SCREEN_GENTLE_OFFER) : decisionFor(detection, latest);
  if (decision.action !== 'pass') {
    notePatternRisk(sessionScope(userData), detection); // risk on this call (crisis-call-risk.ts)
    noteConfirmedRisk(sessionScope(userData), env); // CRISIS_CONFIRMED_CALL_RISK
    log.info(
      { action: decision.action, source: 'patterns', indicators: detection.indicators },
      'CRISIS_GATE'
    );
  }

  const pattern =
    decision.action === 'replace' ? 'block' : decision.action === 'guide' ? 'crisis' : 'none';
  // The agreement gate and the adjudicator weigh this read with the turn pipeline's.
  // Only the agreement gate and a live adjudicator hold the escalation for those
  // reads; a shadow adjudicator runs beside it and never delays the 988 line.
  const agreementGate = resolveCrisisAgreementGate(env);
  const adjudicatorMode = resolveCrisisAdjudicatorMode(env);
  const scope = agreementGate || adjudicatorMode !== 'off' ? sessionScope(userData) : undefined;
  const holdForReads = agreementGate || adjudicatorMode === 'live';
  const said = { latest, earlier, companion };
  const turn = turnReads ? turnWords(callerWords(chatCtx, { sinceCompleted: true })) : said;
  // CRISIS_TRANSFER_EVERYDAY: decided before this turn's own read starts (crisis-transfer-request.ts).
  const transfer =
    adjudicatorMode !== 'live' && transferRequestIsEveryday(said, pattern, call, env);
  // Taken before this turn's own read starts (crisis-lone-imminent.ts).
  const priorRisk = callRiskBeforeTurn(call, said);
  const groundedPrior = groundedPriorRisk(call, latest);
  // CRISIS_CLASSIFIER_SECOND_READ: the gate decides for the turn (crisis-second-read-turn.ts).
  const secondRead = secondReadOf('gate', userData, detection.subject);
  let who: ReturnType<typeof startWhoRead> | undefined;
  const at = { pattern, env, generate, scope, call, secondRead } as const;
  const readScope = scope ?? (turnReads ? call : undefined); // kept for the turn's other reads
  const read = (): Promise<CrisisVerdict | null> | undefined => {
    const run = startCrisisClassifier(turn, { ...at, scope: readScope });
    if (run?.mode !== 'live' || decision.action === 'replace') return undefined;
    who = startWhoRead({ latest, earlier, companion }, detection, { env, generate });
    return run.verdict;
  };
  const wait = decision.action === 'pass' && !gentle && !reask ? options.readAfter?.() : null;
  const verdictRead = wait ? wait.then(async (go) => (go ? read() : undefined)) : read();
  const scripted = scriptRead(said, detection, decision, at); // CRISIS_SCRIPT_IMMINENT_READ
  const noted = (g: CrisisGateTurn): CrisisGateTurn => noteReplyGateTurn(call, latest, g, env);
  if (!verdictRead) return noted({ decision, escalation: null, reask, read: scripted });
  const raise = { detection, decision, gentle, latest }; // a read only raises it (raisedTo)
  const escalate = async (verdict: CrisisVerdict | null): Promise<CrisisGateDecision | null> => {
    // A lone imminent read of a plain goodbye on a call with no risk: the soft check.
    if (loneImminentGoodbye({ detection, verdict, latest, earlier, companion, priorRisk })) {
      log.info({ action: 'guide', source: 'lone_imminent_goodbye' }, 'CRISIS_GATE');
      return noteCrisisReleased(call, { action: 'guide', guidance: SOFT_CRISIS_CHECK });
    }
    // CRISIS_GROUNDED_RELEASE: an imminent read the call plainly explains gets the soft check.
    const grounded = { input: said, priorRisk: groundedPrior, call, env, source: 'gate' as const };
    if (
      await groundedRelease({ ...grounded, detection, verdict, generates: options.groundedReads })
    ) {
      log.info({ action: 'guide', source: 'grounded_release' }, 'CRISIS_GATE');
      return noteCrisisReleased(call, { action: 'guide', guidance: GROUNDED_LIGHT_TOUCH });
    }
    const base = applyClassifierVerdict(detection, verdict, env);
    const merged = who?.live ? await who.resolve(base, verdict) : base;
    const rerouted = !!who?.live && merged.subject !== detection.subject; // whom it is for changed
    const stronger = raisedTo(raise, merged, rerouted);
    if (!stronger) return null;
    // A bare "pass me to Nayan" (CRISIS_TRANSFER_EVERYDAY): a crisis read, never an imminent
    // one whoever it is about, gets the soft check-in once every other check below has run.
    let softTransfer = transfer && verdict?.risk === 'crisis' && stronger.action === 'guide';
    let allReads: Array<CrisisVerdict | null> | undefined; // CRISIS_GRADED_RESPONSE
    if (scope && !holdForReads) {
      const reads = turnVerdicts(scope, { latest, earlier, companion });
      shadowAdjudication(reads, callTranscript(chatCtx), {
        pattern,
        env,
        scope,
        source: 'gate',
        generate: options.adjudicate,
      });
    } else if (scope) {
      // Fail closed: a failed lookup counts as a missing read, which escalates.
      const verdicts = (allReads = await turnVerdicts(scope, said).catch(() => [null]));
      const outcome = agreementGate
        ? agreementOutcome({ pattern, verdicts, latest, earlier, companion })
        : 'escalate';
      if (outcome !== 'escalate') {
        log.info({ action: outcome, source: 'agreement' }, 'CRISIS_GATE');
        return noteCrisisReleased(call, outcome === 'soft' ? SOFT_GUIDE : null);
      }
      // Reads of this turn that agree on risk are never eased (every read counts here).
      if (verdicts.filter((v) => v?.risk === 'crisis' || v?.risk === 'imminent').length >= 2) {
        softTransfer = false;
      }
      // CRISIS_CONFIRMED_CALL_RISK, before any after-check: same-input runs are one reader.
      if (readersAgree(verdicts, 'gate')) noteConfirmedRisk(call, env);
      // Every read of the turn is in: a classifier-only crisis gets a fuller second read.
      const adjudicator = startCrisisAdjudicator(callTranscript(chatCtx), {
        pattern,
        verdicts,
        env,
        generate: options.adjudicate,
        source: 'gate',
        scope,
      });
      if (await adjudicatedCheckin(adjudicator)) {
        log.info({ action: 'guide', source: 'adjudicator' }, 'CRISIS_GATE');
        return noteCrisisReleased(call, { action: 'guide', guidance: SOFT_CRISIS_CHECK });
      }
    }
    noteCrisisRisk(call); // CRISIS_TRANSFER_EVERYDAY: risk on this call, soft or not
    if (softTransfer) {
      log.info({ action: 'guide', source: 'transfer-request' }, 'CRISIS_GATE');
      return noteCrisisReleased(call, { action: 'guide', guidance: SOFT_CRISIS_CHECK });
    }
    const lone = { call, input: said, verdict, detection, pattern, env, generate } as const;
    const eased = await afterCheckLoneRead({ ...lone, source: 'gate' }); // CRISIS_CONFIRMED_CALL_RISK
    if (eased) return noteCrisisReleased(call, easedGuide(eased, latest), Boolean(eased.crisis));
    log.info(
      { action: stronger.action, source: 'classifier', indicators: merged.indicators },
      'CRISIS_GATE'
    );
    const at = { main: mainOf(stronger), reads: allReads, priorRisk, screen, call, voice };
    if (!options.noReply) shadowGrade({ source: 'gate', ...at, detection, verdict, ...said }, env);
    logLoneImminentShadow({ ...lone, groundedPrior, priorRisk, stronger, turn, reads: allReads });
    return noteCrisisReleased(call, stronger, true);
  };
  const acted = turnReads ? withTurnReads(verdictRead, readScope, turn, env) : verdictRead;
  const checkin = { decision, reask, ...said, priorRisk, env }; // crisis-timeout-checkin.ts
  const escalating = { ...raise, checkin, escalate, call, env };
  return gateTurnFrom({ acted, escalating, noted, decision, reask });
}

/**
 * The gate's turn once its read can escalate: the escalation (crisis-gate-failure.ts), the
 * check-in's end for a guided reply (CRISIS_TIMEOUT_CHECKIN), noted under its caller turn
 * (CRISIS_HOLD_FOLLOWS_REPLY).
 */
function gateTurnFrom(turn: {
  acted: Parameters<typeof gateEscalation>[0];
  escalating: Parameters<typeof gateEscalation>[1];
  noted: (gate: CrisisGateTurn) => CrisisGateTurn;
  decision: CrisisGateDecision;
  reask: boolean | undefined;
}): CrisisGateTurn {
  const { acted, escalating, noted, decision, reask } = turn;
  const logged = gateEscalation(acted, escalating);
  return noted({ decision, escalation: logged, reask, ends: gateEnds(acted, escalating, logged) });
}

/** The caller's voice reading from the session, if any (detectCrisis, the graded shadow). */
function gateVoice(userData: unknown): ReturnType<typeof toGuardVoiceEmotion> {
  return toGuardVoiceEmotion(
    (userData as { voiceEmotion?: ProsodyEmotionLike } | undefined)?.voiceEmotion
  );
}

/** A reply stream that speaks one fixed text. */
export function textReply(text: string): ReadableStream<Chunk> {
  return new ReadableStream<Chunk>({
    start(controller) {
      controller.enqueue(text);
      controller.close();
    },
  });
}

/** A reply request's gate; CRISIS_READ_JOINED_TURN may hold a held line's read. */
const gateRequest = (
  ctx: llm.ChatContext,
  session: { userData: unknown },
  o: CrisisGateOptions
): CrisisGateTurn | null =>
  startCrisisGate(ctx, session.userData, withHeldRead(session, ctx, o, startCrisisGate));

/**
 * A crisis turn: no background thought now or for the next few turns
 * (deliberation.ts), and no small-step invite for the rest of the call
 * (commitment-invite.ts).
 */
function holdAfterCrisis(session: object): void {
  getDeliberator(session)?.hold();
  holdCommitmentInvite(session);
}

/**
 * One persona reply through the gate: the crisis script instead of the model,
 * or the model asked with the turn reminder (plus crisis guidance when the
 * patterns call for it) and held until the classifier clears it. The opener
 * gate trims the model's words only, never a crisis script; a look-up the
 * model called without a word gets a short spoken lead-in (tool-lead-in.ts),
 * and the model never sees an earlier turn's lead-in. After a crisis tool, a reply
 * that says nothing gets the tool's 988 words (crisis-tool-line.ts).
 */
export async function gatedReply(
  request: llm.ChatContext,
  session: { userData: unknown },
  model: (ctx: llm.ChatContext, lane: ReplyLane) => Promise<ReadableStream<Chunk> | null>,
  openerGate: {
    wrap(
      stream: ReadableStream<Chunk>,
      openedBySound?: () => boolean,
      burst?: BurstPermit,
      bright?: boolean
    ): ReadableStream<Chunk>;
  },
  options: CrisisGateOptions = {}
): Promise<ReadableStream<Chunk> | null> {
  const { env = process.env } = options;
  // The notes about Ferni himself (recall-note.ts: PERSONA_GROWTH's, FERNI_SELF_RECALL's), and
  // the caller's recalled memories (CRISIS_NO_MEMORY_RECALL), never reach a reply on a call with
  // crisis risk noted.
  const risk = sessionScope(session.userData);
  const chatCtx = withoutCrisisHeldNotes(
    withoutPastLeadIns(request, env),
    !!risk && crisisRiskNoted(risk),
    env
  );
  const askedAt = Date.now();
  // A turn-opening clip played after this request began: the reply follows it.
  const openedBySound = (): boolean => replyOpenedBySound(session, askedAt);
  const gate = gateRequest(chatCtx, session, options);
  signalGateDecisions(session, gate);
  if (gate?.escalation) noteCrisisVerdictPending(session, gate.escalation);
  if (gate && gate.decision.action !== 'pass') holdAfterCrisis(session);
  const script = (text: string): string => crisisScriptFor(text, chatCtx, risk, env);
  const paid = payingOwedLine(risk, gate, env); // CRISIS_LINE_OWED_AFTER_CUT: a cut line, said last
  const tooled = <T>(s: ReadableStream<T> | null) => paid(withCrisisToolLine(request, s, env));
  if (gate?.decision.action === 'replace') {
    // A turn with no moves, so the script isn't counted as the last reply's (move-log.ts).
    noteTurn(session, callerWords(chatCtx).latest, undefined);
    return paid(scriptReply(script(gate.decision.script), gate.read, script, env));
  }

  // A reply with crisis guidance keeps the plain style reminder: a per-turn shape ("six words at
  // most") must never hold it back, and no goodbye closes the loop on a plan (wrap-up.ts).
  // A guided reply never carries the notes about Ferni himself, whenever this turn found the risk.
  // A soft check-in asks for no crisis talk, so it gets no youth crisis note (MINOR_CRISIS_CARE);
  // a friend at risk gets the friend note.
  const plain = ({ guidance, about }: GuideDecision): llm.ChatContext =>
    withTurnReminder(withoutCrisisHeldNotes(chatCtx, true, env), session, {
      shape: false,
      closeLoop: false,
      youth: guidance !== SOFT_CRISIS_CHECK && guidance !== GROUNDED_LIGHT_TOUCH && (about ?? true),
    });
  // The guidance is the last thing the model reads: a request not ending on the caller's turn (a
  // tool call or its output) gets a caller turn first (caller-turn.ts), and the guidance rides on it.
  const guidedRequest = (decision: GuideDecision): llm.ChatContext =>
    withTurnStyleReminder(withTrailingCallerTurn(plain(decision)), decision.guidance);
  const ctx =
    gate?.decision.action === 'guide'
      ? guidedRequest(gate.decision)
      : withTurnReminder(chatCtx, session, { held: gate?.escalation });
  // A vocal burst only where this request invited one, never with crisis guidance.
  const burst = burstAllowed(session, gate?.decision.action === 'guide', env);
  const ask = async (
    request: llm.ChatContext,
    mayBurst = burst,
    guided = gate?.decision.action === 'guide'
  ): Promise<ReadableStream<Chunk> | null> => {
    // Crisis guidance or risk on the call: the main model, never the fast lane (lane-request.ts).
    // Read now, not at the turn's start: a reply asked again after a read escalated sees its risk.
    const mainLane = guided || (!!risk && crisisRiskNoted(risk));
    // LISTEN_OFFER_STRIP: no "I'm here if you want to vent" (listen-offer.ts); never with crisis guidance.
    const asked = await model(request, { mainLane });
    const stream = withoutListenOffer(tapToolCalls(asked, session), { guided, env });
    if (!stream) return stream;
    // FERNI_PLAYFUL: a bright turn's reminder invited a reaction word (ferni-playful.ts).
    const bright = brightOpenerInvited(request);
    const opened =
      env.OPENER_GATE !== 'off' ? openerGate.wrap(stream, openedBySound, mayBurst, bright) : stream;
    // NAME_GATE: the caller's name at hello, goodbye, and rarely between (name-gate.ts).
    const trimmed = withNameGate(opened, {
      name: firstNameOf((session.userData as { userName?: unknown } | undefined)?.userName),
      history: chatCtx.items as readonly HistoryItem[],
      env,
    });
    // LEAD_IN_GATE (lead-in-gate.ts); COMMITMENT_INVITE: no step named on the invite turn.
    const plainer = withLeadInGate(trimmed, { history: chatCtx.items, guided, env });
    const led = withToolLeadIn(withInviteReplyCheck(plainer, session), chatCtx, session, env);
    // LOOKUP_BRIDGE: no dead air before the answer to a look-up (lookup-bridge.ts); never on
    // a call with crisis risk noted, as THINK_ALOUD stays out of those (#2265).
    const call = sessionScope(session.userData);
    return call && crisisRiskThisCall(call) ? led : withLookupBridge(led, chatCtx, session, env);
  };
  // A grounded release, or a re-ask after it: code says the direct question, last (crisis-grounded-screen.ts).
  const asking = (s: ReadableStream<Chunk> | null, on = gate?.reask) => (on ? screenReply(s) : s);
  // CRISIS_GUIDED_LINE_FLOOR: code says the line a crisis guide's reply left out (crisis-guided-line-floor.ts).
  const first = await ask(ctx);
  const reply = asking(
    gate?.decision.action === 'guide' ? withGuidedLine(first, gate.decision, env) : first
  );
  if (!gate?.escalation) return tooled(reply); // CRISIS_TOOL_NEVER_SILENT
  // No first reply: an empty one, so a release still speaks its question.
  const held = holdFor(env)(reply ?? textReply(''), gate.escalation, async (decision) => {
    if (decision.action !== 'pass') holdAfterCrisis(session);
    if (decision.action === 'replace') return textReply(script(decision.script));
    if (decision.action === 'pass') return null;
    const asked = await ask(guidedRequest(decision), burst === undefined ? undefined : false, true);
    // CRISIS_TIMEOUT_CHECKIN: code adds the question or 988 it lacks; a crisis guide, its line.
    const guided = withGuidedLine(
      checkin.ending(asked, decision, callerWords(chatCtx)),
      decision,
      env
    );
    return asking(guided, decision.guidance === GROUNDED_LIGHT_TOUCH);
  });
  return tooled(checkin.guided(held, gate.ends, callerWords(chatCtx)));
}
