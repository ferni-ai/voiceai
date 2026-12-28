/**
 * After the turn processor answers, the voice turn handler hands the turn to helpers that may fail
 * without failing the turn: speculative TTS, the emotion, expression and holistic dispatchers, the
 * naturalness engine, voice biomarkers, feedback context, the trust and outreach signals, the
 * calendar check, the extensibility hook, and on the direct-tool path the memory read and the
 * reply. An error can quote the caller (a store error its query, a reply error its prompt), so
 * each line carries the error class, never its message (#4949). Each row names the line it must
 * see, so it cannot pass by never logging.
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';

const SENTINEL = 'Dolores Ruiz at 14 Larkspur Lane';
const h = vi.hoisted(() => {
  process.env.LOG_LEVEL = 'debug'; // diag drops lines below its level, read once at import
  const state: {
    logged: unknown[][];
    result: Record<string, unknown>;
    memory: unknown;
    reply: () => Promise<unknown>;
  } = { logged: [], result: {}, memory: null, reply: () => Promise.resolve({ success: true }) };
  return state;
});
const failure = () => new Error(`helper failed for ${SENTINEL}`);
const fails = () => Promise.reject(failure());
const throws = () => {
  throw failure();
};

/** Both loggers the handler writes through: LiveKit's log() and diag's safe logger. */
function captureLogger(): Record<string, unknown> {
  const capture = (...args: unknown[]) => void h.logged.push(args);
  const logger: Record<string, unknown> = {
    trace: capture,
    debug: capture,
    info: capture,
    warn: capture,
    error: capture,
    fatal: capture,
  };
  logger.child = () => logger;
  return logger;
}

vi.mock('@livekit/agents', async (importOriginal) => {
  const real = await importOriginal<typeof import('@livekit/agents')>();
  const logger = captureLogger();
  return { ...real, log: () => logger };
});
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const logger = captureLogger();
  return {
    ...(await importOriginal<typeof import('../../../utils/safe-logger.js')>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});
vi.mock('../../processors/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  processTurn: vi.fn(async () => h.result),
}));
vi.mock(
  '../../../intelligence/context-builders/memory-retrieval-builder.js',
  async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    buildMemoryRetrievalContext: async () => h.memory,
  })
);
vi.mock('../../../services/performance/speculative-tts.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  speculateTTS: fails,
}));
vi.mock('../../realtime/emotion-event-dispatcher.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  dispatchEmotionEvents: fails,
  dispatchExpressionUpdate: fails,
  dispatchHolisticEvents: fails,
}));
vi.mock('../../../speech/naturalness/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  processTurn: throws,
}));
vi.mock('../../../speech/voice-biomarkers/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getVoiceBiomarkerPipeline: throws,
}));
vi.mock('../../../intelligence/context-builders/feedback-context.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  buildFeedbackContext: fails,
}));
vi.mock('../proactive-outreach-message.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  buildProactiveOutreachPayload: () => ({}),
}));
vi.mock('../../../services/calendar/ambient-calendar-awareness.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getAmbientCalendarContext: fails,
}));
vi.mock('../../../personas/bundles/extensibility-integration.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  onBeforeResponse: async () => (h.result.hookFails ? fails() : null),
}));
vi.mock('../../shared/generate-reply-gateway.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateReplyBySessionId: () => h.reply(),
}));
vi.mock('../../../speech/coordination/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  coordinatedSay: vi.fn(),
}));

const { handleUserTurn } = await import('../turn-handler.js');
type Ctx = Parameters<typeof handleUserTurn>[0];

const emotion = { primary: 'sad', intensity: 0.6 };
/** What the processor answers on an ordinary turn: enough to reach every helper. */
const ordinary = () => ({
  analysis: { analysis: { emotion, intent: { primary: 'sharing' } } },
  context: { injections: [], elapsedMs: 0 },
  emotional: { ...emotion, distressLevel: 0.2 },
  response: {},
  identity: {},
  crisis: { isCrisis: false },
  semanticRouting: { holisticContext: { relationship: 'friend' } },
  trustContext: {
    hasEmotionalMismatch: true,
    hasGrowthReflection: true,
    hasCelebration: true,
    topicsToAvoid: [],
    hasProactiveOutreach: true,
    proactiveOutreach: { type: 'thinking_of_you' },
  },
});
/** The direct-tool path: a tool answered, the reply is generated from its result. */
const directTool = () => ({
  ...ordinary(),
  semanticRouting: {
    bypassLLM: true,
    toolResult: { toolId: 'weather', success: true, output: 'Sunny', speakableResponse: 'Sunny.' },
    metrics: { confidence: 0.9 },
    routingPath: 'direct',
  },
});

let n = 0;
/** One turn; the trust and outreach signals fail to send. */
async function turn(result: Record<string, unknown>, turnCount = 3): Promise<void> {
  h.result = result;
  await handleUserTurn({
    turnCtx: llm.ChatContext.empty(),
    userText: 'The bus was late again but I finally got the job',
    contextOnly: true,
    persona: { id: 'ferni', name: 'Ferni', displayName: 'Ferni' },
    services: { sessionId: `helper-error-logs-${++n}`, userId: 'user-riley-test' },
    userData: { turnCount, voiceBiomarkers: { primary: 'stressed', stressLevel: 0.7 } },
    sendDataMessage: (type: string) =>
      type === 'trust_signal' || type === 'proactive_outreach' ? fails() : Promise.resolve(),
  } as unknown as Ctx);
}

/** The message of every captured line that holds the caller's words. */
const leaks = () =>
  h.logged.filter((a) => JSON.stringify(a).includes(SENTINEL)).map((a) => String(a[1]));
const linesFor = (message: string): Array<Record<string, unknown>> =>
  h.logged
    .filter((a) => String(a[1]).includes(message))
    .map((a) => a[0] as Record<string, unknown>);

/** The named line was logged, each time with the error class, and no line holds the words. */
async function expectClassOnly(message: string, times = 1): Promise<void> {
  await vi.waitFor(() => expect(linesFor(message)).toHaveLength(times));
  for (const line of linesFor(message)) expect(line).toMatchObject({ error: 'Error' });
  expect(leaks()).toEqual([]);
}

afterEach(() => {
  h.logged.length = 0;
  h.memory = null;
  h.reply = () => Promise.resolve({ success: true });
});

describe('a voice turn logs its failed helpers without the caller words', () => {
  it.each([
    ['Speculative TTS failed', 1],
    ['Emotion dispatch failed', 1],
    ['Expression dispatch failed', 1],
    ['Holistic dispatch failed', 1],
    ['Naturalness engine error', 1],
    ['Voice biomarker analysis failed', 1],
    ['Feedback context error', 1],
    ['Trust signal send failed', 3],
    ['Proactive outreach send failed', 1],
    ['Calendar ambient check failed', 1],
  ])(
    'an ordinary turn whose helper fails logs %s with the error class only',
    async (line, times) => {
      await turn(ordinary());
      await expectClassOnly(line, times);
    }
  );

  it('a failed extensibility hook logs the error class only', async () => {
    await turn({ ...ordinary(), hookFails: true });
    await expectClassOnly('Extensibility hook failed');
  });

  it('a direct-tool reply that fell back logs no error text', async () => {
    h.reply = () =>
      Promise.resolve({ success: false, usedFallback: true, error: `no ${SENTINEL}` });
    await turn(directTool());
    const lines = linesFor('DIRECT TOOL: generateReply failed, fallback was used');
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toHaveProperty('error');
    expect(leaks()).toEqual([]);
  });

  it('a direct-tool reply that throws logs the error class only', async () => {
    h.reply = fails;
    await turn(directTool());
    await expectClassOnly('DIRECT TOOL: generateReply threw');
  });

  it('a direct-tool memory read that throws logs the error class only', async () => {
    // Empty for the ordinary join (length 0); reading its first injection throws.
    h.memory = {
      injections: {
        length: 0,
        get 0() {
          return throws();
        },
      },
    };
    await turn(directTool());
    await expectClassOnly('FTIS V2: Memory retrieval failed');
  });
});
