/**
 * ON_BEHALF_PRIOR_CALLS (#4469), the agent side: a call placed for Sam knows how Sam's
 * last calls to the same number ended, from the signed dispatch only, and the prompt
 * gives it the way a person making the call would use it ("I tried you Tuesday too"),
 * never as a log. Owner decision 2026-11-29: never anything Linda said, no notes.
 *
 * Real path: the dispatch the server builds and signs (prior-calls.ts, on-behalf-dispatch.ts)
 * → setupCallTypeContexts (metadata-parser.ts, on-behalf-signed-context.ts) → the outbound
 * prompt (outbound-call-context.ts, prior-call-lines.ts). Fictional people and words only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Call state is its own tests' (call-as-persona.test.ts): kept off Firestore, only the prompt is read.
vi.mock('../../outbound-call/on-behalf-call-lifecycle.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../outbound-call/on-behalf-call-lifecycle.js')>()),
  beginOnBehalfCall: vi.fn(async () => undefined),
}));

const { setupCallTypeContexts } = await import('../metadata-parser.js');
const { outboundCallContextBuilder, getOutboundCallContext } =
  await import('../../../intelligence/context-builders/external/outbound-call-context.js');
const { buildOnBehalfDispatch, signOnBehalfDispatch } =
  await import('../../../services/outreach/on-behalf-dispatch.js');
const { withPriorCalls } = await import('../../../services/outreach/prior-calls.js');
type Dispatch = ReturnType<typeof buildOnBehalfDispatch>;

const KEY = 'test-dispatch-key';
const DAY = 86_400_000;
/** Thursday 2026-11-26, 11:00 in Denver, where Sam lives. */
const NOW = Date.parse('2026-11-26T18:00:00Z');
const PURPOSE = 'ask if she can come Sunday';
const TUESDAY_VOICEMAIL = {
  at: NOW - 2 * DAY,
  status: 'voicemail' as const,
  voicemailLeft: true as const,
  ownerPurpose: PURPOSE,
};
/** GROUNDED_CLAIMS' line for a call with no earlier one in front of Ferni (main). */
const NO_EARLIER_CALL = "If they ask about an earlier call or message you can't see here";
const KNOWS_ONLY = "Of those earlier calls you know only what's above.";
const HEADER = 'Earlier calls you made to Linda for Sam (for you to know, not to read out):';

const call = (over: Partial<Dispatch> = {}): Dispatch =>
  buildOnBehalfDispatch({
    callId: 'call-sam-linda-2',
    requester: {
      userId: 'sam-uid',
      name: 'Sam',
      timezone: 'America/Denver',
      originalSessionId: 'sam-app-call',
    },
    contact: { name: 'Linda', phone: '+15555550123', relationship: 'friend' },
    purpose: PURPOSE,
    objective: 'deliver_message',
    callType: 'personal',
    ...over,
  });

const signed = (d: object): string => JSON.stringify(signOnBehalfDispatch(d as Dispatch, KEY));

let n = 0;
/** The prompt Ferni gets; `metadata` is what the parser saw (room metadata may be merged in). */
async function promptFor(raw: string, metadata: Record<string, unknown> = JSON.parse(raw)) {
  const sessionId = `ob-prior-${++n}`;
  await setupCallTypeContexts(metadata, 'on_behalf_call', sessionId, `room-prior-${n}`, raw);
  const injections = await outboundCallContextBuilder.build({ services: { sessionId } } as never);
  return {
    prompt: injections.map((i) => i.content).join('\n\n'),
    context: getOutboundCallContext(sessionId),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubEnv('DISPATCH_SIGNING_SECRET', KEY);
  vi.stubEnv('LIVEKIT_API_SECRET', '');
  vi.stubEnv('CALL_OPENING_AMD', 'off');
  vi.stubEnv('GROUNDED_CLAIMS', 'on');
  vi.stubEnv('ON_BEHALF_FULL_CONTEXT', 'off');
  vi.stubEnv('ON_BEHALF_PRIOR_CALLS', 'on');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('ON_BEHALF_PRIOR_CALLS off', () => {
  it("row 1: a signed lastCalls changes nothing: the context and prompt are main's", async () => {
    vi.stubEnv('ON_BEHALF_PRIOR_CALLS', 'off');
    const main = await promptFor(signed(call()));
    const carried = await promptFor(signed(call({ lastCalls: [TUESDAY_VOICEMAIL] })));
    expect(carried.prompt).toBe(main.prompt);
    expect(carried.context).not.toHaveProperty('lastCalls');
    expect(carried.prompt).toContain(NO_EARLIER_CALL);
    expect(carried.prompt).not.toContain('Earlier calls you made');
  });
});

describe('ON_BEHALF_PRIOR_CALLS on: the prompt', () => {
  it('row 2: a voicemail Tuesday, then a new call: said the way a person would, once', async () => {
    const { prompt, context } = await promptFor(signed(call({ lastCalls: [TUESDAY_VOICEMAIL] })));
    expect(context).toMatchObject({ lastCalls: [TUESDAY_VOICEMAIL] });
    expect(context).toMatchObject({ lastCallsZone: 'America/Denver' });
    expect(prompt).toContain(
      `${HEADER}\n- Tuesday: you got Linda's voicemail and left a message. Sam wanted the same thing then.`
    );
    expect(prompt).toContain(
      'if it helps, mention it once, lightly ("I left you a message Tuesday"). Never list calls, days or how each one ended.'
    );
    // GROUNDED_CLAIMS' "nothing in front of you" gives way to what Ferni really has.
    expect(prompt).not.toContain(NO_EARLIER_CALL);
    expect(prompt).toContain(KNOWS_ONLY);
    expect(prompt.split(PURPOSE)).toHaveLength(2); // Sam's words once, not again for Tuesday
  });

  it("row 3: nobody picked up yesterday, about something else: Sam's own words, quoted", async () => {
    const yesterday = {
      at: NOW - DAY,
      status: 'no_answer' as const,
      ownerPurpose: 'tell her the dinner moved to seven',
    };
    const { prompt } = await promptFor(signed(call({ lastCalls: [yesterday] })));
    expect(prompt).toContain(
      `- Yesterday: you called and nobody picked up. What Sam asked you to pass on or ask then, in Sam's words: "tell her the dinner moved to seven"`
    );
    expect(prompt).toContain('("I tried you yesterday too")');
  });

  it('row 4: with ON_BEHALF_FULL_CONTEXT on too, the context carries both', async () => {
    vi.stubEnv('ON_BEHALF_FULL_CONTEXT', 'on');
    const { prompt, context } = await promptFor(signed(call({ lastCalls: [TUESDAY_VOICEMAIL] })));
    expect(context).toMatchObject({ fullContext: true, relationship: 'friend' });
    expect(context).toMatchObject({ lastCalls: [TUESDAY_VOICEMAIL] });
    expect(prompt).toContain("Linda is Sam's friend.");
    expect(prompt).toContain(HEADER);
  });
});

describe('ON_BEHALF_PRIOR_CALLS on: only what the owner allowed, only signed', () => {
  it('row 5: allowlist: callee words, summaries, transcripts and notes in a stored record never reach the prompt', async () => {
    const stored = {
      capturedAt: new Date(NOW - 2 * DAY).toISOString(),
      transcript: 'CANARY-TRANSCRIPT',
      request: {
        purpose: PURPOSE,
        resolvedContact: { name: 'Linda', phone: '+15555550123', notes: 'CANARY-NOTES' },
        userPreferences: { additionalContext: 'CANARY-CONTEXT' },
      },
      outcome: {
        status: 'voicemail',
        voicemailLeft: true,
        message: 'CANARY-MESSAGE',
        transcriptSummary: 'CANARY-SUMMARY',
        outcome: 'CANARY-OUTCOME',
        actionItems: ['CANARY-ACTION'],
      },
    };
    const records = { load: async () => ({ deferred: [], results: [stored] }) };
    const sent = await withPriorCalls(call(), NOW, records);
    const fromServer = await promptFor(signed(sent));
    expect(fromServer.prompt).toContain(HEADER); // the block is there; only the canaries are not
    expect(fromServer.prompt).not.toMatch(/CANARY/);
    expect(JSON.stringify(fromServer.context)).not.toMatch(/CANARY/);

    // A signed entry carrying extra fields: rebuilt through the allowlist, the rest dropped.
    const stuffed = {
      ...TUESDAY_VOICEMAIL,
      message: 'CANARY-SAID',
      transcriptSummary: 'CANARY-SUM',
      notes: 'CANARY-NOTE',
    };
    const direct = await promptFor(signed(call({ lastCalls: [stuffed] })));
    expect(direct.context?.lastCalls).toEqual([TUESDAY_VOICEMAIL]);
    expect(`${direct.prompt}${JSON.stringify(direct.context)}`).not.toMatch(/CANARY/);
  });

  it('row 6: an unsigned, altered or room-merged lastCalls is ignored', async () => {
    const withCalls = call({ lastCalls: [TUESDAY_VOICEMAIL] });
    const altered = { ...JSON.parse(signed(call())), lastCalls: [TUESDAY_VOICEMAIL] };
    const signedRaw = signed(call());
    const cases = [
      { raw: JSON.stringify(withCalls) }, // never signed
      { raw: JSON.stringify(altered) }, // added after signing
      { raw: signedRaw, metadata: { ...JSON.parse(signedRaw), lastCalls: [TUESDAY_VOICEMAIL] } }, // merged room metadata
    ];
    for (const { raw, metadata } of cases) {
      const { prompt, context } = await promptFor(raw, metadata);
      expect(context).not.toHaveProperty('lastCalls');
      expect(prompt).not.toContain('Earlier calls you made');
      expect(prompt).toContain(NO_EARLIER_CALL);
    }
  });

  it("row 7: no earlier calls (none, empty or none that ended) means main's text", async () => {
    vi.stubEnv('ON_BEHALF_PRIOR_CALLS', 'off');
    const main = (await promptFor(signed(call()))).prompt;
    vi.stubEnv('ON_BEHALF_PRIOR_CALLS', 'on');
    const failed = { at: NOW - DAY, status: 'failed', ownerPurpose: PURPOSE };
    for (const lastCalls of [undefined, [], [failed]]) {
      const { prompt, context } = await promptFor(signed({ ...call(), lastCalls }));
      expect(prompt).toBe(main);
      expect(context).not.toHaveProperty('lastCalls');
    }
  });

  it('row 8: at most two earlier calls reach the prompt', async () => {
    const three = [1, 2, 3].map((d) => ({ at: NOW - d * DAY, status: 'no_answer' as const }));
    const { context, prompt } = await promptFor(signed(call({ lastCalls: three })));
    expect(context?.lastCalls).toHaveLength(2);
    expect(prompt).toContain('- Yesterday: you called and nobody picked up.');
    expect(prompt).toContain('- Tuesday: you called and nobody picked up.');
    expect(prompt).not.toContain('- Monday:');
  });
});
