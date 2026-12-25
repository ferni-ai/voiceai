/**
 * CALL_ASK_READS_RECORDS (off by default): "did you call my dad?" asked of
 * recallFromMemory is answered from the call records, never from memory.
 *
 * Dev nightly 2026-12-18: asked whether he had called someone, Ferni ran
 * recallFromMemory instead of callStatus, got the last conversation's summary
 * back, and told two calls that never happened. recallFromMemory is in every
 * tool set (the retrieval core and the lean always-on set), so the records
 * reach the model on whichever of the two it picks, in the same round trip:
 * no extra tool, no extra model turn, no prompt growth.
 *
 * The answer is callStatus's own (telephony/call-status-tool.ts callStatusReply:
 * owner-only, read-only, an honest "can't check" when the records side is not
 * installed), under CALL_RECORDS_HEADER so the narration guard reads it as a call
 * result (agents/personas/call-narration.ts). Off: recallFromMemory as before.
 *
 * @module tools/domains/memory/recall-call-records
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { errorFields } from '../../../utils/error-class.js';
import { historyOf } from '../../handoff/handoff-consent.js';
import { latestUserText } from '../../retrieval/turn-tool-retrieval.js';
import { askedCallWord, CALL_RECORDS_HEADER } from '../telephony/call-asked.js';
import { callOnRecord, callStatusReply } from '../telephony/call-status-tool.js';

const log = createLogger({ module: 'RecallCallRecords' });

/** What the model sees when the records could not be read: never the memory summary. */
const RECORDS_UNREAD =
  "I can't check on that call from here right now. Say so; don't guess how it went.";

/**
 * The call records' answer when the caller's latest turn (or, without one, the
 * topic the model passed) asks about a call Ferni was asked to make: always for a
 * question only a call fits ("did you call my dad?"), and for one that also fits
 * everyday talk ("what did Sam say?") only when the records hold a call to Sam.
 * Undefined otherwise, and always with the flag off.
 */
export async function callRecordsAnswer(
  topic: string,
  userId: string | undefined,
  runCtx: unknown,
  env: Env = process.env
): Promise<string | undefined> {
  if (!flagOn('CALL_ASK_READS_RECORDS', env)) return undefined;
  const history = historyOf(runCtx);
  const said = history ? latestUserText(history) : null;
  const asked = askedCallWord(said ?? topic);
  if (!asked) return undefined;
  const session = (runCtx as { session?: unknown } | undefined)?.session;
  const live = typeof session === 'object' && session !== null ? session : undefined;
  try {
    // "what did my doctor say?" also fits a memory question: the records answer only
    // when they hold a call to that person; otherwise memory answers, as with the flag off
    if (!asked.sure && !(asked.word && (await callOnRecord(userId, asked.word, live)))) {
      return undefined;
    }
    const reply = await callStatusReply(userId, asked.word ?? '', live);
    log.info({ named: asked.word !== undefined }, 'call question answered from the records');
    return `${CALL_RECORDS_HEADER} ${reply}`;
  } catch (error) {
    log.warn(errorFields(error), 'call records unread for a call question');
    return `${CALL_RECORDS_HEADER} ${RECORDS_UNREAD}`;
  }
}
