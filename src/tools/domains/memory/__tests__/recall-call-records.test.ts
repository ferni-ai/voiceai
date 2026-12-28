/**
 * CALL_ASK_READS_RECORDS (#5573): "did you call my dad?" asked of recallFromMemory
 * is answered from the call records (callStatus's own answer), never from the
 * memory summary. Dev nightly 2026-12-18 (paraphrased): Ferni ran recallFromMemory
 * for such a question and told calls that never happened.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';

const callStatusReply = vi.hoisted(() =>
  vi.fn(async (_uid: string | undefined, who: string, _session?: object | string) =>
    who ? `No call to ${who} in the last 30 days.` : 'Ask the caller who they mean.'
  )
);
/** Whether the records hold a call to this person: none by default. */
const callOnRecord = vi.hoisted(() =>
  vi.fn(async (_uid: string | undefined, _who: string, _session?: object) => false)
);
vi.mock('../../telephony/call-status-tool.js', () => ({ callStatusReply, callOnRecord }));
const search = vi.hoisted(() => vi.fn(async () => 'they wanted a call to their dad'));
vi.mock('../../../../services/unified-memory-service.js', () => ({
  getUnifiedMemoryService: () => ({ search, recordFeedback: vi.fn() }),
}));

import { CALL_RECORDS_HEADER } from '../../telephony/call-asked.js';
import { callRecordsAnswer } from '../recall-call-records.js';
import { recallFromMemoryDef } from '../tools.js';
import { recallFromMemoryUnifiedDef } from '../tools-unified.js';
import type { ToolContext } from '../../../registry/types.js';

const UID = 'user_test_5573';
const sessionSaying = (words: string) => ({
  session: { history: { items: [llm.ChatMessage.create({ role: 'user', content: words })] } },
});
const ON = { CALL_ASK_READS_RECORDS: 'on' };
const OFF = { CALL_ASK_READS_RECORDS: 'off' };

beforeEach(() => {
  callStatusReply.mockClear();
  callOnRecord.mockReset();
  callOnRecord.mockResolvedValue(false);
});
afterEach(() => vi.unstubAllEnvs());

describe('callRecordsAnswer', () => {
  it('on: the caller asking whether Ferni called someone gets the records, by person', async () => {
    const run = sessionSaying('Hey, did you call my dad yet?');
    const out = await callRecordsAnswer('dad', UID, run, ON);
    expect(out).toBe(`${CALL_RECORDS_HEADER} No call to dad in the last 30 days.`);
    expect(callStatusReply).toHaveBeenCalledWith(UID, 'dad', run.session);
  });

  it('on: a pronoun asks the records with no person', async () => {
    const out = await callRecordsAnswer('the call', UID, sessionSaying('Did you reach her?'), ON);
    expect(out).toBe(`${CALL_RECORDS_HEADER} Ask the caller who they mean.`);
  });

  // Verifier, #6140: everyday questions about someone were answered from the call records
  it.each([
    ['What did my doctor say about my knee, do you remember?', 'doctor'],
    ['Did my landlord answer about the lease?', 'landlord'],
    ['How did it go with my sister at dinner, did I tell you?', 'sister'],
  ])('on: %j with no call to them on record is left to memory', async (words, who) => {
    expect(await callRecordsAnswer(who, UID, sessionSaying(words), ON)).toBeUndefined();
    expect(callOnRecord).toHaveBeenCalledWith(UID, who, expect.anything());
    expect(callStatusReply).not.toHaveBeenCalled();
  });

  it('on: "what did Sam say?" with a call to Sam on record gets the records', async () => {
    callOnRecord.mockResolvedValue(true);
    const run = sessionSaying('What did Sam say?');
    const out = await callRecordsAnswer('Sam', UID, run, ON);
    expect(out).toBe(`${CALL_RECORDS_HEADER} No call to Sam in the last 30 days.`);
    expect(callOnRecord).toHaveBeenCalledWith(UID, 'Sam', run.session);
  });

  it('on: "did she pick up?" names no one to look up, so memory answers', async () => {
    expect(await callRecordsAnswer('', UID, sessionSaying('Did she pick up?'), ON)).toBeUndefined();
    expect(callStatusReply).not.toHaveBeenCalled();
  });

  it('on: "did you call my dad?" never waits on the records check', async () => {
    await callRecordsAnswer('dad', UID, sessionSaying('Did you call my dad?'), ON);
    expect(callOnRecord).not.toHaveBeenCalled();
    expect(callStatusReply).toHaveBeenCalledWith(UID, 'dad', expect.anything());
  });

  it('on: with no caller words, the topic the model passed is read', async () => {
    const out = await callRecordsAnswer('did you call my mom', UID, undefined, ON);
    expect(out).toBe(`${CALL_RECORDS_HEADER} No call to mom in the last 30 days.`);
  });

  it('on: any other recall is left to memory', async () => {
    const run = sessionSaying('What were my retirement goals again?');
    expect(await callRecordsAnswer('retirement goals', UID, run, ON)).toBeUndefined();
    expect(callStatusReply).not.toHaveBeenCalled();
  });

  it('on: records that throw say so, never the memory summary', async () => {
    callStatusReply.mockRejectedValueOnce(new Error('records down'));
    const out = await callRecordsAnswer('dad', UID, sessionSaying('Did you call my dad?'), ON);
    expect(out).toMatch(new RegExp(`^${CALL_RECORDS_HEADER} I can't check on that call`));
  });

  it('off: nothing is read, as before', async () => {
    const run = sessionSaying('Did you call my dad?');
    expect(await callRecordsAnswer('dad', UID, run, OFF)).toBeUndefined();
    expect(callStatusReply).not.toHaveBeenCalled();
  });
});

describe('recallFromMemory asked "did you call my dad?"', () => {
  const SUMMARY = 'they wanted Ferni to call their dad about Sunday dinner';
  const run = (words = 'Did you call my dad?') => ({
    ...sessionSaying(words),
    userData: {
      userId: UID,
      services: {
        userProfile: {
          totalConversations: 3,
          relationshipStage: 'friend',
          preferredTopics: [],
          goals: [],
          lastConversationSummary: SUMMARY,
        },
      },
    },
  });
  const execute = async (words?: string): Promise<unknown> => {
    const tool = recallFromMemoryDef.create({ agentId: 'ferni', userId: UID } as ToolContext);
    const fn = (tool as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute;
    return fn({ topic: 'calling their dad' }, { ctx: run(words), toolCallId: 't1' });
  };

  it('on: "what did my doctor say?" with no call to the doctor answers from memory', async () => {
    vi.stubEnv('CALL_ASK_READS_RECORDS', 'on');
    const out = String(await execute('What did my doctor say about my knee, do you remember?'));
    expect(out).toContain(SUMMARY);
    expect(out).not.toContain(CALL_RECORDS_HEADER);
    expect(callStatusReply).not.toHaveBeenCalled();
  });

  it('on: answers from the call records, not the last conversation', async () => {
    vi.stubEnv('CALL_ASK_READS_RECORDS', 'on');
    const out = String(await execute());
    expect(out).toBe(`${CALL_RECORDS_HEADER} No call to dad in the last 30 days.`);
    expect(out).not.toContain('Sunday dinner');
  });

  it('off: answers from the last conversation, as before', async () => {
    vi.stubEnv('CALL_ASK_READS_RECORDS', 'off');
    expect(String(await execute())).toContain(SUMMARY);
    expect(callStatusReply).not.toHaveBeenCalled();
  });
});

describe('the registry recallFromMemory (tools-unified.ts)', () => {
  const execute = async (): Promise<unknown> => {
    const tool = recallFromMemoryUnifiedDef.create({
      agentId: 'ferni',
      userId: UID,
    } as ToolContext);
    const fn = (tool as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute;
    const ctx = { ...sessionSaying('Did you call my dad?'), userData: { userId: UID } };
    return fn({ topic: 'calling their dad' }, { ctx, toolCallId: 't2' });
  };

  it('on: answers from the call records, never the memory search', async () => {
    vi.stubEnv('CALL_ASK_READS_RECORDS', 'on');
    expect(String(await execute())).toBe(
      `${CALL_RECORDS_HEADER} No call to dad in the last 30 days.`
    );
  });

  it('off: answers from the memory search, as before', async () => {
    vi.stubEnv('CALL_ASK_READS_RECORDS', 'off');
    expect(String(await execute())).toContain('they wanted a call to their dad');
  });
});
