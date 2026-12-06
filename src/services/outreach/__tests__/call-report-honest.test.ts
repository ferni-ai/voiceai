/**
 * CALL_REPORT_HONEST (#4473): the report of a call Ferni made for Sam says what happened
 * once, in the model's summary, never a sentiment template; Linda's words go out once; the
 * email says the outcome, never Sam's purpose rewritten by a regex; and a model reply that
 * is missing, broken or doesn't fit is reported as "no summary", never as a success.
 * Real paths: the model read (OpenAI by a stubbed fetch, no Gemini client), the lifecycle
 * (completeOnBehalfCall), the capture (live report, email) on the shared fakes
 * (callback-harness.ts). Flag off is main, pinned. Fictional people: Sam (user), Linda (called).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CallOutcome } from '../../../tools/domains/telephony/types.js';

const store = await vi.hoisted(async () => (await import('./callback-fake-store.js')).callbackFakeStore()); // prettier-ignore
vi.mock('../../superhuman/firestore-utils.js', () => ({ getFirestoreDb: () => store.db }));
vi.mock('../delivery/push-notifications.js', () => ({
  isPushNotificationsAvailable: () => false,
  sendPushNotification: vi.fn(),
}));
vi.mock('../guarded-text.js', () => ({ sendGuardedText: vi.fn(async () => ({ sent: false })) }));
const calendar = vi.hoisted(() => ({
  createEvent: vi.fn(async (_userId: string, _event: { startTime: Date }) => ({})),
  hasAnyProviderConnected: vi.fn(async () => true),
}));
vi.mock('../../calendar/index.js', () => calendar);
const saved = vi.hoisted(() => ({ zone: 'America/Los_Angeles' as string | undefined }));
vi.mock('../user-contact.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../user-contact.js')>()),
  getUserContactInfo: vi.fn(async () => (saved.zone ? { timezone: saved.zone } : undefined)),
}));
// No Gemini client: the only model is OpenAI, answered by the stubbed fetch below.
vi.mock('../../../config/gemini-config.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../config/gemini-config.js')>()),
  getGeminiClient: async () => null,
}));

const {
  addTranscriptTurn,
  analyzeCallTranscript,
  analyzeCompletedCall,
  getActiveTranscript,
  initializeTranscriptCapture,
} = await import('../call-transcript-intelligence.js');
const { completeOnBehalfCall } = await import('../../../agents/outbound-call/on-behalf-call-lifecycle.js'); // prettier-ignore
const { parseCallInsights } = await import('../call-report-honest.js');
const { callResultDetails } = await import('../call-result-text.js');
const { LINDA, useCallbackHarness } = await import('./callback-harness.js');
const { placed, toldSam } = useCallbackHarness({ store, calendar, saved });

const FLAG = 'CALL_REPORT_HONEST';
const SUMMARY = 'Your mom loved hearing from you and is free for lunch on Sunday.';
const DETAILED = 'Linda talked about her garden and her knee, and is free for lunch on Sunday.';
const PASS_ON = 'Bring the blue dish back when you come';
const TODO = 'Plan lunch with your mom on Sunday';
const NO_SUMMARY = "I talked with Linda, but I couldn't put together a summary of the call.";
const times = (text: string, part: string): number => text.split(part).length - 1;

/** The model's JSON reply, every field the prompt asks for; `over` replaces, `drop` removes. */
function reply(over: Record<string, unknown> = {}, drop: string[] = []): string {
  const r: Record<string, unknown> = {
    summary: SUMMARY,
    detailedSummary: DETAILED,
    keyPoints: ['lunch on Sunday'],
    emotionalTone: { recipientMood: 'happy', overallSentiment: 'positive', notableEmotions: [] },
    actionItems: [TODO],
    messagesForUser: [PASS_ON],
    callbackRequested: false,
    callbackDetails: null, // models write null for "none"
    relationshipSignals: [],
    topicsMentioned: ['family'],
    objectiveAchieved: true,
    objectiveNotes: null,
    callQuality: 'good',
    ...over,
  };
  for (const key of drop) delete r[key];
  return JSON.stringify(r);
}

/** OpenAI answers `content`; null: it fails (500). Returns the prompts it was sent. */
function modelReplies(content: string | null): string[] {
  vi.stubEnv('OPENAI_API_KEY', 'test-key');
  const prompts: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: { body: string }) => {
      prompts.push((JSON.parse(init.body) as { messages: Array<{ content: string }> }).messages[1].content); // prettier-ignore
      if (content === null) return { ok: false, status: 500 } as Response;
      return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) } as unknown as Response; // prettier-ignore
    })
  );
  return prompts;
}

/** Sam's call to Linda, end to end through the lifecycle, with the model answering `content`. */
async function callLinda(content: string | null) {
  modelReplies(content);
  const at = placed();
  const { callId } = at.call;
  initializeTranscriptCapture(callId, LINDA, 'mother');
  addTranscriptTurn(callId, 'agent', "Hi Linda, it's Ferni for Sam.");
  addTranscriptTurn(callId, 'recipient', 'Oh lovely. Have Sam bring the blue dish back when you come.'); // prettier-ignore
  const outcome = await completeOnBehalfCall(`s-${callId}`, at.call, 120, true, {
    readDisposition: () => undefined,
    readTranscript: (id) => getActiveTranscript(id)?.turns.slice() ?? null,
    analyze: analyzeCompletedCall,
    report: vi.fn(async () => undefined),
  });
  expect(outcome).not.toBeNull();
  return { at, outcome: outcome as CallOutcome };
}

const linda = {
  callId: 'c-direct',
  contactName: LINDA,
  relationship: 'mother',
  turns: [{ role: 'recipient' as const, content: 'Oh lovely, thanks for calling.' }],
  duration: 120,
  capturedAt: '',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CALL_REPORT_HONEST on: what happened, once', () => {
  it("a validated reply's outcome is the summary alone; Linda's words appear once", async () => {
    vi.stubEnv(FLAG, 'on');
    const { at, outcome } = await callLinda(reply());
    expect(outcome).toMatchObject({
      status: 'completed',
      objectiveAchieved: true,
      outcome: SUMMARY,
      message: PASS_ON,
      actionItems: [TODO],
      transcriptSummary: DETAILED, // still kept on the record
    });
    const told = await toldSam(outcome, at);
    for (const surface of ['live', 'email'] as const) {
      expect(times(told[surface], SUMMARY)).toBe(1);
      expect(times(told[surface], PASS_ON)).toBe(1);
      expect(times(told[surface], DETAILED)).toBe(1); // the details keep it, as on main
      expect(told[surface]).not.toMatch(/Great news|Just talked to|wanted me to tell you|I was able to/); // prettier-ignore
    }
  });

  it("the analysis prompt asks for Sam's terms, once; off it is main's prompt", async () => {
    vi.stubEnv(FLAG, 'on');
    const on = modelReplies(reply());
    await analyzeCallTranscript(linda, 'check in on her', 'Sam');
    expect(on[0]).toContain('the way Sam talks about their mother (for a mother, "your mom")');
    expect(on[0]).toContain('messagesForUser, word for word, and not again in the summary');
    vi.stubEnv(FLAG, 'off');
    const off = modelReplies(reply());
    await analyzeCallTranscript(linda, 'check in on her', 'Sam');
    expect(off[0].endsWith('this is about relationships, not just information.')).toBe(true);
  });

  it("the email says the outcome and never rewrites Sam's purpose", async () => {
    const said = "Your mom says no rush, she'll keep dinner warm.";
    const send = async () => {
      const at = placed();
      const late = { ...at, request: { ...at.request, purpose: "tell her I'm running late" } };
      const outcome: CallOutcome = { callId: at.call.callId, status: 'completed', objectiveAchieved: true, outcome: said }; // prettier-ignore
      return (await toldSam(outcome, late)).email;
    };
    vi.stubEnv(FLAG, 'on');
    const on = await send();
    expect(on).toContain(`**What happened:** ${said}`);
    expect(on).not.toMatch(/pass along your message|Great news|i'm running late/i);
    vi.stubEnv(FLAG, 'off'); // main: the regex rewrite
    expect(await send()).toContain("Great news - I was able to pass along your message to her i'm running late"); // prettier-ignore
  });

  it('the details keep the long summary, a worrying one included, on and off', () => {
    const base: CallOutcome = { callId: 'c', status: 'completed', objectiveAchieved: true, outcome: SUMMARY }; // prettier-ignore
    const worrying = "Linda said she feels hopeless and doesn't want to be here anymore.";
    for (const flag of ['on', 'off']) {
      vi.stubEnv(FLAG, flag);
      expect(callResultDetails(LINDA, { ...base, transcriptSummary: worrying })).toBe(worrying);
      expect(callResultDetails(LINDA, { ...base, transcriptSummary: DETAILED })).toBe(DETAILED);
    }
  });
});

describe('CALL_REPORT_HONEST on: no success the call cannot show', () => {
  it.each([
    ['missing emotionalTone', reply({}, ['emotionalTone'])],
    ['objectiveAchieved as a string', reply({ objectiveAchieved: 'yes' })],
    ['an empty summary', reply({ summary: '  ' })],
    ['not JSON', 'Sure! Linda was happy.'],
  ])('a reply with %s does not throw and reports no summary, not achieved', async (_n, content) => {
    vi.stubEnv(FLAG, 'on');
    const { outcome } = await callLinda(content);
    expect(outcome).toMatchObject({
      status: 'completed',
      objectiveAchieved: false,
      summaryUnavailable: true,
      outcome: NO_SUMMARY,
    });
    expect(JSON.stringify(outcome)).not.toContain(SUMMARY);
  });

  it('off (main): objectiveAchieved "yes" is passed on as a success', async () => {
    const { outcome } = await callLinda(reply({ objectiveAchieved: 'yes' }));
    expect(outcome.objectiveAchieved).toBe('yes');
  });

  it('with no model: no summary, not achieved; off, main claims success', async () => {
    vi.stubEnv(FLAG, 'on');
    expect((await callLinda(null)).outcome).toMatchObject({
      objectiveAchieved: false,
      summaryUnavailable: true,
      outcome: NO_SUMMARY,
    });
    vi.stubEnv(FLAG, 'off');
    expect((await callLinda(null)).outcome).toMatchObject({
      objectiveAchieved: true,
      outcome: 'Just talked to Linda! Spoke with Linda about check in on her.',
    });
  });

  it('the no-model fallback says the goal was not met, never the purpose as done', async () => {
    vi.stubEnv(FLAG, 'on');
    modelReplies(null);
    const on = await analyzeCallTranscript(linda, 'check in on her', 'Sam');
    expect(on).toMatchObject({ objectiveAchieved: false, summary: NO_SUMMARY, keyPoints: [] });
    vi.stubEnv(FLAG, 'off');
    const off = await analyzeCallTranscript(linda, 'check in on her', 'Sam');
    expect(off).toMatchObject({ objectiveAchieved: true, summary: 'Spoke with Linda about check in on her.' }); // prettier-ignore
  });

  it("a failed check names fields only, never the reply's words", () => {
    vi.stubEnv(FLAG, 'on');
    const words = 'Linda said the marmalade is ready';
    expect(() => parseCallInsights(reply({ summary: words }, ['emotionalTone']))).toThrow(
      'Call analysis reply failed its check: emotionalTone'
    );
    expect(() => parseCallInsights(words)).toThrow(/^Call analysis reply is not JSON$/);
    for (const bad of [reply({ summary: words }, ['emotionalTone']), words]) {
      try {
        parseCallInsights(bad);
      } catch (error) {
        expect(String(error)).not.toContain('marmalade');
      }
    }
  });
});

describe('CALL_REPORT_HONEST off: main, byte for byte', () => {
  it('the sentiment template; her words in outcome, action items and details', async () => {
    const { at, outcome } = await callLinda(reply());
    const main = `Great news from Linda! ${SUMMARY} Linda wanted me to tell you: ${PASS_ON}`;
    expect(outcome.outcome).toBe(`${main} Just so you know: ${TODO}`);
    expect(outcome.actionItems).toEqual([`Linda said: ${PASS_ON}`, TODO]);
    const told = await toldSam(outcome, at);
    expect(times(told.live, PASS_ON)).toBe(2);
    expect(times(told.email, PASS_ON)).toBe(3);
    expect(told.email).toContain(DETAILED);
    expect(told.email).toContain('Great news - I was able to check in on her');
  });
});
