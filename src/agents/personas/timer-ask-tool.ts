/**
 * A clear "set a timer" turn calls quickTimer instead of leaving the choice to the model.
 *
 * On a plain timer ask the model sometimes called findTools and stopped there, or called no
 * tool, so no timer was set. With TIMER_ASK_FORCES_TOOL on, llmNode forces the tool choice of
 * the turn's first request to quickTimer. An alarm ask goes to quickAlarm, only when the
 * request offers it. The request after the tool's output is never forced, so the model still
 * speaks the confirmation.
 *
 * Only a plain imperative inside one clause is forced: an optional softener ("please", "can you",
 * "i want you to", "let's"), set / start / put on, a timer or an alarm, and its value right after
 * it: a duration for a timer ("for ten minutes", "a 10 minute timer"), a clock time for an alarm
 * ("for 7", "at 7:30"). A negation before the verb in that clause blocks it. Anything else, such
 * as a bare "set a timer", talk about timers, or a value from another clause, is left to the
 * model, as before the flag.
 *
 * Never forced: a main-lane request (crisis guidance, or crisis risk noted on the call), a
 * request that already follows a tool call, a turn the understanding says needs no tool, or a
 * tool the request doesn't offer (logged with the tool name only, never the caller's words).
 *
 * @module agents/personas/timer-ask-tool
 */

import type { llm } from '@livekit/agents';
import { flagOn, type Env } from '../../config/env-flag.js';
import type { ReplyLane } from '../model-provider/lane-request.js';
import { callerWordsAnswered } from '../shared/reply-caller-turn.js';
import { createLogger } from '../../utils/safe-logger.js';
import { understandingFor } from './turn-understanding.js';

const log = createLogger({ module: 'TimerAskTool' });

// One ask is one clause: a value or a negation in another clause says nothing about this one.
const CLAUSE_BREAK = /[,.;!?]|\b(?:also|but|because|and then)\b/i;

// What may come before the verb: an opening word, then softeners. The softeners take their
// negated forms too ("i don't want you to", "could you not"), so the negation scan, not the
// shape, is what rules those out.
const OPENER = '(?:(?:hey|ok|okay|so|um|uh|oh|alright|and|ferni)\\s+)*';
const SOFTENER =
  "(?:please|just|let['’]?s|(?:can|could|will|would|can['’]?t|couldn['’]?t|won['’]?t|wouldn['’]?t) you(?: not)?|(?:i|we)(?: \\S+){0,2}? (?:want|need) you to|(?:i|we)(?:['’]d| would) like you to)";
const ASK = new RegExp(
  `^(${OPENER}(?:${SOFTENER}\\s+)*)(?:set|start|put on)\\s+(?:(?:me|us)\\s+)?(?:an?|the)\\s+(.*)$`,
  'i'
);
const NEGATION =
  /\b(?:no|not|never|cannot|(?:do|does|did|is|are|was|were|wo|ca|should|would|could|has|have|had|must|need|ai)n['’]?t)\b/i;

// The value the forced tool needs, right after its noun, in the caller's words: digits or the
// number words a transcript carries. Without one the model asks for it instead of making one up.
const NUMBER =
  '(?:\\d+(?:\\.\\d+)?|(?:twenty|thirty|forty|fifty|sixty|ninety)(?:[\\s-](?:one|two|three|four|five|six|seven|eight|nine))?|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|one|two|three|four|five|six|seven|eight|nine)';
const UNIT = '(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)';
const DURATION = `(?:${NUMBER}|an?|half(?: an?)?|(?:a )?quarter of an?)[\\s-]*${UNIT}\\b`;
// "for 8 hours" or "for twenty five hours" is a duration, not a clock time.
const CLOCK = `(?:(?:half|quarter) (?:past|to) )?(?:\\d{1,2}(?::\\d{2})?(?:\\s*[ap]\\.?m\\b\\.?)?|${NUMBER}|noon|midnight)\\b(?!(?:[\\s-]+\\w+)?[\\s-]*${UNIT}\\b)`;
const TIMER_OBJECT = new RegExp(`^(?:timer for ${DURATION}|${DURATION}[\\s-]+timer\\b)`, 'i');
const ALARM_OBJECT = new RegExp(`^alarm (?:for|at) ${CLOCK}`, 'i');

type TimerTool = 'quickTimer' | 'quickAlarm';

/** The tool one clause asks for, 'negated' when a negation comes before its verb. */
function clauseAsk(clause: string): TimerTool | 'negated' | undefined {
  const ask = ASK.exec(clause.trim());
  if (!ask) return undefined;
  const [, before = '', object = ''] = ask;
  const tool = TIMER_OBJECT.test(object)
    ? 'quickTimer'
    : ALARM_OBJECT.test(object)
      ? 'quickAlarm'
      : undefined;
  return tool && NEGATION.test(before) ? 'negated' : tool;
}

/**
 * The tool a plain set-timer or set-alarm imperative names, when one clause carries the whole
 * ask with its value. A negated ask, or asks for both tools, is left to the model.
 * @internal Exported for tests; production reaches it through forcedToolFor.
 */
export function timerAskTool(said: string): TimerTool | undefined {
  const asks = new Set(said.split(CLAUSE_BREAK).map(clauseAsk));
  asks.delete(undefined);
  if (asks.size !== 1 || asks.has('negated')) return undefined;
  return [...asks][0] as TimerTool;
}

/** Whether a tool call or its output already follows the caller's last message. */
function followsToolCall(request: llm.ChatContext): boolean {
  for (let i = request.items.length - 1; i >= 0; i--) {
    const item = request.items[i] as { type?: string; role?: string };
    if (item.type === 'function_call' || item.type === 'function_call_output') return true;
    if (item.type === 'message' && item.role === 'user') return false;
  }
  return false;
}

/** llmNode: the tool choice this request must use, or undefined to leave it to the model. */
export function forcedToolFor(
  request: llm.ChatContext,
  tools: llm.ToolContext,
  lane: ReplyLane | undefined,
  session: object,
  env: Env = process.env
): llm.ToolChoice | undefined {
  if (!flagOn('TIMER_ASK_FORCES_TOOL', env) || lane?.mainLane || followsToolCall(request)) return;
  const said = callerWordsAnswered(request.items);
  const name = timerAskTool(said);
  if (!name || understandingFor(session, said, env)?.needsTool === false) return;
  if (!(name in tools.functionTools)) {
    log.info({ tool: name }, 'Timer ask, tool not offered');
    return;
  }
  return { type: 'function', function: { name } };
}
