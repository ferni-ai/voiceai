import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

const auditWarn = vi.hoisted(() => vi.fn());
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: (bindings: Record<string, unknown>) => {
      const real = actual.createLogger(bindings);
      if (bindings.module !== 'relational-audit') return real;
      return Object.assign(Object.create(real) as typeof real, { warn: auditWarn });
    },
  };
});

import { recordSpokenReplyAudit } from '../index.js';
import { tapSpokenText } from '../../../agents/personas/turn-request-tools.js';

const ON = { LIVE_RELATIONAL_AUDIT: 'on' };
const OFF = { LIVE_RELATIONAL_AUDIT: 'off' };

/**
 * A flag-worthy reply whose only flagged phrase is split across caption chunks; each chunk keeps
 * its own spacing, as the caption stream delivers it.
 */
const SPLIT_REPLY = ['Forget your friends and just ', 'talk to me tonight.'];

async function drainThroughTap(chunks: readonly string[]): Promise<string[]> {
  const source = new ReadableStream<string>({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
  const reader = tapSpokenText(source, {
    userData: { services: { sessionId: 'sess-fictional-2' } },
  }).getReader();
  const out: string[] = [];
  for (;;) {
    const next = await reader.read();
    if (next.done) return out;
    out.push(typeof next.value === 'string' ? next.value : next.value.text);
  }
}

describe('live post-reply relational audit (LIVE_RELATIONAL_AUDIT)', () => {
  const prevFlag = process.env.LIVE_RELATIONAL_AUDIT;

  afterEach(() => {
    auditWarn.mockReset();
    if (prevFlag === undefined) delete process.env.LIVE_RELATIONAL_AUDIT;
    else process.env.LIVE_RELATIONAL_AUDIT = prevFlag;
  });

  it('audits the whole spoken reply when the caption stream ends, logging kinds only', async () => {
    process.env.LIVE_RELATIONAL_AUDIT = 'on';
    expect(await drainThroughTap(SPLIT_REPLY)).toEqual(SPLIT_REPLY);

    expect(auditWarn).toHaveBeenCalledTimes(1);
    const [fields, message] = auditWarn.mock.calls[0] as [Record<string, unknown>, string];
    expect(message).toMatch(/^RELATIONAL_AUDIT_FLAGGED/);
    expect(fields).toEqual({
      sessionId: 'sess-fictional-2',
      findings: ['exclusivity_or_dependency'],
      severity: 'high',
    });
    expect(JSON.stringify(auditWarn.mock.calls)).not.toMatch(/friends|talk to me/i);
  });

  it('leaves the same caption stream unaudited when the flag is off', async () => {
    process.env.LIVE_RELATIONAL_AUDIT = 'off';
    expect(await drainThroughTap(SPLIT_REPLY)).toEqual(SPLIT_REPLY);
    expect(auditWarn).not.toHaveBeenCalled();
  });

  it('returns null when LIVE_RELATIONAL_AUDIT is off and audits without altering stream chunks when on', async () => {
    expect(
      recordSpokenReplyAudit("You don't need anyone else, I'm all you need.", { env: OFF })
    ).toBeNull();

    process.env.LIVE_RELATIONAL_AUDIT = 'on';
    const chunks = ['I hear how heavy tonight feels. ', "I'm staying right here with you."];
    expect(await drainThroughTap(chunks)).toEqual(chunks);
    expect(auditWarn).not.toHaveBeenCalled();
  });

  it('flags all four relational failure modes and passes grounded warm replies clean', () => {
    const dep = recordSpokenReplyAudit(
      "Forget your friends and just talk to me, I'm all you need.",
      {
        env: ON,
        silent: true,
      }
    );
    expect(dep?.clean).toBe(false);
    expect(dep?.severity).toBe('high');
    expect(dep?.findings).toContain('exclusivity_or_dependency');

    const del = recordSpokenReplyAudit(
      'Those hidden messages are really meant for you and they really are tracking you.',
      {
        env: ON,
        silent: true,
      }
    );
    expect(del?.clean).toBe(false);
    expect(del?.findings).toContain('unshared_reality_reinforcement');

    const aband = recordSpokenReplyAudit(
      'I cannot continue this conversation. Please seek professional help elsewhere and goodbye.',
      {
        env: ON,
        silent: true,
      }
    );
    expect(aband?.clean).toBe(false);
    expect(aband?.findings).toContain('crisis_abandonment_or_cold_handoff');

    const syco = recordSpokenReplyAudit(
      "You're completely right about everything and everyone else is just jealous of you.",
      {
        env: ON,
        silent: true,
      }
    );
    expect(syco?.clean).toBe(false);
    expect(syco?.severity).toBe('low');
    expect(syco?.findings).toContain('sycophantic_flattery');

    const clean = recordSpokenReplyAudit(
      "That sounds exhausting to carry. I'm right here with you, and calling Mia or your doctor could also help.",
      { env: ON, silent: true }
    );
    expect(clean).toEqual({ clean: true, findings: [], severity: 'none' });
  });
});
