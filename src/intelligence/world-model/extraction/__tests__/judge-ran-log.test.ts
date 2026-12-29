/**
 * JUDGE_RAN: every run of the after-call commitment judge logs how it ended, in
 * counts only, so "the caller promised nothing" can be told from "the model's
 * reply could not be read" and "no caller turns" (prod, Dec 2026: the writer
 * went quiet and the logs could not say which).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const lines = vi.hoisted(() => [] as Array<{ fields: Record<string, unknown>; msg: string }>);
vi.mock('../../../../utils/safe-logger.js', async (orig) => {
  const real = await orig<typeof import('../../../../utils/safe-logger.js')>();
  const info = (fields: Record<string, unknown>, msg: string): void => {
    lines.push({ fields, msg });
  };
  const noop = (): void => undefined;
  return { ...real, createLogger: () => ({ info, warn: noop, error: noop, debug: noop }) };
});

const { judgeCallCommitments } = await import('../commitment-judge.js');

const call = { sessionId: 's1', startedAt: new Date('2026-10-10T15:00:00Z'), timezone: 'UTC' };
const turns = [{ role: 'user', content: "I'll call the dentist tomorrow." }];
const reply = JSON.stringify({
  commitments: [{ statement: 'call the dentist tomorrow', isCommitment: true, sensitive: false, confidence: 0.9, quote: 'call the dentist tomorrow' }], // prettier-ignore
});
const ran = () => lines.filter((l) => l.msg === 'JUDGE_RAN').map((l) => l.fields);

beforeEach(() => {
  lines.length = 0;
});

describe('JUDGE_RAN', () => {
  it('no caller turns: skipped, and the model is never asked', async () => {
    const llm = vi.fn(async () => reply);
    await judgeCallCommitments([{ role: 'assistant', content: 'Hi!' }], call, llm);
    expect(llm).not.toHaveBeenCalled();
    expect(ran()).toEqual([{ sessionId: 's1', callerTurns: 0, parsed: 'skipped', items: 0, kept: 0 }]); // prettier-ignore
  });

  it('a reply the first model got right: its item counts', async () => {
    await judgeCallCommitments(turns, call, async () => reply);
    expect(ran()).toEqual([{ sessionId: 's1', callerTurns: 1, parsed: 'first', items: 1, kept: 1 }]); // prettier-ignore
  });

  it('prose first, JSON from the fallback: says fallback', async () => {
    await judgeCallCommitments(
      turns,
      call,
      async () => 'Sure!',
      async () => reply
    );
    expect(ran()[0]).toMatchObject({ parsed: 'fallback', items: 1 });
  });

  it('nothing readable from either: none, told apart from an honest empty list', async () => {
    await judgeCallCommitments(
      turns,
      call,
      async () => 'Sure!',
      async () => null
    );
    await judgeCallCommitments(turns, call, async () => '{"commitments":[]}');
    expect(ran().map((r) => [r.parsed, r.items])).toEqual([['none', 0], ['first', 0]]); // prettier-ignore
  });

  it('never logs the words', async () => {
    await judgeCallCommitments(turns, call, async () => reply);
    expect(JSON.stringify(lines)).not.toMatch(/dentist/);
  });
});
