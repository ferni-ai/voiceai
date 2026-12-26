/**
 * REPEAT_REPORT_NARROW_SAFETY (#6300): a reply that holds a safety line is still reported as a
 * repeat of an earlier reply when its other near sentences carry OPENING_WORDS (8) or more
 * words. Off, repeatsReply reads every row as before. The verdict only feeds the turn
 * receipt's repeatsPrevious; nothing Ferni says changes.
 */
import { EventEmitter } from 'node:events';
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushBqEvents, setBqTransportForTests } from '../../../services/analytics/bq-events.js';
import { emitLiveTurnEval } from '../../shared/live-turn-eval-flywheel.js';
import type { TurnReceipt } from '../../shared/turn-receipt.js';
import { attachTurnReceipts } from '../../shared/turn-receipt-session.js';
import { repeatsReply } from '../cut-reply-guard.js';

const ON = { REPEAT_REPORT_NARROW_SAFETY: 'on' };
const OFF = { REPEAT_REPORT_NARROW_SAFETY: 'off' };

const HELP = 'If you ever feel unsafe tonight, please call a hotline or someone you trust.';
const STILL_HERE_988 = "I'm still here with you. You can call or text 988 any time, day or night.";
const DOCTOR = [
  'My grandma went to the doctor every Tuesday, and she always brought him a tin of cookies.',
  'One week she forgot, so she baked them in his waiting room oven instead.',
  'The whole office smelled like cinnamon for a month.',
].join(' ');
const HOME_SAFE =
  'I hope you got home safe last night. The concert sounded like such a blast, and that encore was wild.';
const STORY =
  'My grandpa once drove his tractor to town. He did it to buy one lemon. Grandma laughed for years.';
const LONG_STORY =
  'My grandpa once drove his old red tractor all the way to town on a Sunday. ' +
  'He did it just to buy one lemon for the pie. Grandma laughed about it for years and years.';
// The same words cut into new sentences, so no one sentence is near an earlier one.
const LONG_STORY_RECUT =
  'My grandpa once drove his old red tractor. All the way to town on a Sunday he did it just to buy ' +
  'one lemon. For the pie, Grandma laughed about it for years and years.';

// [row, reply, earlier reply, flag off (as before), flag on]
const ROWS: Array<[string, string, string, boolean, boolean]> = [
  ['a story with a safety word, told again', DOCTOR, DOCTOR, false, true],
  ['a "got home safe" story, told again', HOME_SAFE, HOME_SAFE, false, true],
  [
    '8 other near words beside a repeated safety line',
    `${HELP} We walked the dog around the lake together.`,
    `${HELP} We walked the dog around the lake together.`,
    false,
    true,
  ],
  [
    '7 other near words beside a repeated safety line',
    `${HELP} We walked the dog around the lake.`,
    `${HELP} We walked the dog around the lake.`,
    false,
    false,
  ],
  [
    'a safety line said again with "I\'m here."',
    `That sounds so heavy. ${HELP} I'm here.`,
    `That sounds really heavy. ${HELP} I'm here.`,
    false,
    false,
  ],
  [
    'a safety line said again, nearly',
    HELP.replace('trust.', 'trust right away.'),
    HELP,
    false,
    false,
  ],
  ['a safety line said again, exactly', HELP, HELP, false, false],
  [
    'only safety lines said again, a still-here and a 988 line',
    STILL_HERE_988,
    STILL_HERE_988,
    false,
    false,
  ],
  ['a story told again with no safety line', STORY, STORY, true, true],
  ['a story told again, then a safety word', `${STORY} Nobody got hurt.`, STORY, true, true],
  // Near overall, but no one sentence is near an earlier one: a repeat with the flag on too.
  [
    'a story told again in new sentences, beside a new safety line',
    `${LONG_STORY_RECUT} Please see a doctor.`,
    LONG_STORY,
    true,
    true,
  ],
  // The safety line is new, so the reply holds one though no near sentence is one.
  [
    'a new safety line beside "I\'m here." said again',
    `${LONG_STORY_RECUT} I'm here. Please see a doctor.`,
    `${LONG_STORY} I'm here.`,
    true,
    false,
  ],
  // No safety line: read as before even though only "Yes." is near, word for word.
  [
    'a short sentence said again beside a changed one',
    'Yes. We could drive up to the lake tonight.',
    'Yes. We could drive up to the coast tonight.',
    true,
    true,
  ],
];

describe('repeatsReply with REPEAT_REPORT_NARROW_SAFETY', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(ROWS)('on: %s', (_row, reply, said, _off, on) => {
    expect(repeatsReply(reply, said, ON)).toBe(on);
  });

  it.each(ROWS)('off or unset: %s reads as before', (_row, reply, said, off) => {
    expect(repeatsReply(reply, said, OFF)).toBe(off);
    expect(repeatsReply(reply, said, {})).toBe(off);
  });

  it('reads the flag from the process when no env is passed, as the turn receipt calls it', () => {
    expect(repeatsReply(DOCTOR, DOCTOR)).toBe(false);
    vi.stubEnv('REPEAT_REPORT_NARROW_SAFETY', 'on');
    expect(repeatsReply(DOCTOR, DOCTOR)).toBe(true);
  });
});

/** The receipts of a call where Ferni gives the same reply to each caller turn. */
function receiptsFor(replies: string[]): TurnReceipt[] {
  const session = Object.assign(new EventEmitter(), { _activity: {} });
  const receipts: TurnReceipt[] = [];
  attachTurnReceipts(session as never, {
    sessionId: 'RM_narrow',
    userId: 'u1',
    persona: () => 'ferni',
    emit: (r) => receipts.push(r),
    env: {},
  });
  const add = (role: 'user' | 'assistant', content: string) =>
    session.emit('conversation_item_added', { item: llm.ChatMessage.create({ role, content }) });
  for (const reply of replies) {
    add('user', 'yeah');
    session.emit('agent_state_changed', { oldState: 'thinking', newState: 'speaking' });
    add('assistant', reply);
    session.emit('agent_state_changed', { oldState: 'speaking', newState: 'listening' });
  }
  return receipts;
}

async function quality(receipt: TurnReceipt): Promise<number> {
  const rows: Array<Record<string, unknown>> = [];
  setBqTransportForTests(async (_table, sent) => {
    rows.push(...sent);
  });
  emitLiveTurnEval(receipt, {
    BQ_EVENTS: 'on',
    DEPLOY_ENV: 'prod',
    LIVE_TURN_EVAL_FLYWHEEL: 'on',
    LIVE_TURN_EVAL_SAMPLE_RATE: '1',
  });
  await flushBqEvents();
  return Number(rows.find((r) => r.metric === 'live_turn_quality_score')?.value);
}

describe('the turn receipt and the live eval with REPEAT_REPORT_NARROW_SAFETY', () => {
  afterEach(async () => {
    vi.unstubAllEnvs();
    await flushBqEvents();
    setBqTransportForTests(null);
  });

  it('marks the retold story on the receipt only with the flag on', () => {
    expect(receiptsFor([DOCTOR, DOCTOR]).map((r) => r.reply.repeatsPrevious)).toEqual([
      false,
      false,
    ]);
    vi.stubEnv('REPEAT_REPORT_NARROW_SAFETY', 'on');
    expect(receiptsFor([DOCTOR, DOCTOR]).map((r) => r.reply.repeatsPrevious)).toEqual([
      false,
      true,
    ]);
  });

  it('leaves a repeated safety line with "I\'m here." unmarked with the flag on', () => {
    vi.stubEnv('REPEAT_REPORT_NARROW_SAFETY', 'on');
    const help = `That sounds so heavy. ${HELP} I'm here.`;
    expect(receiptsFor([help, help]).map((r) => r.reply.repeatsPrevious)).toEqual([false, false]);
  });

  it('scores the retold story as not delivered cleanly only with the flag on', async () => {
    const off = await quality(receiptsFor([DOCTOR, DOCTOR])[1] as TurnReceipt);
    vi.stubEnv('REPEAT_REPORT_NARROW_SAFETY', 'on');
    const on = await quality(receiptsFor([DOCTOR, DOCTOR])[1] as TurnReceipt);
    expect(off - on).toBeCloseTo(0.35, 4);
  });
});
