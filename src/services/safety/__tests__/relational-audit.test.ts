import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it } from 'vitest';

import { recordSpokenReplyAudit } from '../index.js';
import { tapSpokenText } from '../../../agents/personas/turn-request-tools.js';

const ON = { LIVE_RELATIONAL_AUDIT: 'on' };
const OFF = { LIVE_RELATIONAL_AUDIT: 'off' };

describe('live post-reply relational audit (LIVE_RELATIONAL_AUDIT)', () => {
  const prevFlag = process.env.LIVE_RELATIONAL_AUDIT;

  afterEach(() => {
    if (prevFlag === undefined) delete process.env.LIVE_RELATIONAL_AUDIT;
    else process.env.LIVE_RELATIONAL_AUDIT = prevFlag;
  });

  it('returns null when LIVE_RELATIONAL_AUDIT is off and audits without altering stream chunks when on', async () => {
    expect(
      recordSpokenReplyAudit("You don't need anyone else, I'm all you need.", { env: OFF })
    ).toBeNull();

    process.env.LIVE_RELATIONAL_AUDIT = 'on';
    const chunks = ['I hear how heavy tonight feels. ', "I'm staying right here with you."];
    const source = new ReadableStream<string>({
      start(controller) {
        for (const c of chunks) controller.enqueue(c);
        controller.close();
      },
    });
    const out: string[] = [];
    const reader = tapSpokenText(source, {
      userData: { services: { sessionId: 'sess-fictional-1' } },
    }).getReader();
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      out.push(typeof next.value === 'string' ? next.value : next.value.text);
    }
    expect(out).toEqual(chunks);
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
