/**
 * HANDOFF_OWN_WORDS on a call: the orchestrator says the written handover, and so does the
 * early goodbye (HANDOFF_EARLY_GOODBYE), which drops it when the call moved on while it was
 * being written. Flag off, both say a stock line and no model is asked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { HANDOFF_BANTER } from '../../../services/team-engagement/banter.js';
import { registerEarlyGoodbye, sayGoodbyeEarly } from '../../../tools/handoff/early-goodbye.js';
import { earlyGoodbyeCall } from '../early-goodbye-call.js';
import { AgentOrchestrator, createAgentOrchestrator } from '../orchestrator.js';

const generateContent = vi.hoisted(() => vi.fn());
vi.mock('../../../config/generative-model.js', async (original) => ({
  ...(await original<object>()),
  getGenerativeModel: async () => ({ generateContent }),
}));
vi.mock('../../model-provider/handoff-cache-warm.js', () => ({
  warmIncomingPersona: vi.fn(async () => undefined),
}));

const SESSION = 'handoff-own-words-call';
const WRITTEN = "Okay, here's Peter.";
const says = new Map<string, ReturnType<typeof vi.fn>>();
let unregister = (): void => undefined;

type Config = Parameters<typeof createAgentOrchestrator>[0];
type PersonaAgent = Awaited<ReturnType<Config['createPersonaAgent']>>;
const unused: object = {};

function config(): Config {
  return {
    ctx: unused as Config['ctx'],
    room: unused as Config['room'],
    userParticipant: unused as Config['userParticipant'],
    sessionId: SESSION,
    createPersonaAgent: vi.fn(async (personaId: string) => {
      const say = vi.fn();
      says.set(personaId, say);
      const agent: object = {
        id: `${personaId}-agent`,
        personaId,
        isActive: false,
        session: {},
        cleanup: vi.fn(async () => undefined),
        say,
        setMuted: vi.fn(),
        interrupt: vi.fn(),
      };
      return agent as PersonaAgent;
    }),
  };
}

async function startCall() {
  const orchestrator = createAgentOrchestrator(config());
  await orchestrator.start('ferni');
  const ferni = says.get('ferni');
  if (!ferni) throw new Error('no ferni');
  await vi.waitFor(() => expect(ferni).toHaveBeenCalledTimes(1)); // the opening greeting
  ferni.mockClear();
  generateContent.mockClear();
  return { orchestrator, ferni };
}

beforeEach(() => {
  says.clear();
  generateContent.mockReset();
  generateContent.mockResolvedValue({ response: { text: () => WRITTEN } });
  vi.stubEnv('HANDOFF_TALK_THROUGH', 'off');
  vi.stubEnv('BRIEFED_HANDOFF', 'off');
  vi.stubEnv('HANDOFF_OWN_WORDS', 'on');
  vi.spyOn(
    AgentOrchestrator.prototype as unknown as { estimateSpeechDuration: (t: string) => number },
    'estimateSpeechDuration'
  ).mockReturnValue(0);
});
afterEach(() => {
  unregister();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('HANDOFF_OWN_WORDS on a call', () => {
  it('on: the orchestrator says the written line, once', async () => {
    const { orchestrator, ferni } = await startCall();
    await orchestrator.handoff({ targetPersonaId: 'peter-john', reason: 'asked' });
    expect(ferni.mock.calls.map(([text]) => text)).toEqual([WRITTEN]);
  });

  it('off: the orchestrator says a stock line and asks no model', async () => {
    vi.stubEnv('HANDOFF_OWN_WORDS', 'off');
    const { orchestrator, ferni } = await startCall();
    await orchestrator.handoff({ targetPersonaId: 'peter-john', reason: 'asked' });
    expect(HANDOFF_BANTER.ferni['peter-john']).toContain(ferni.mock.calls[0][0]);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('on: the early goodbye says the written line', async () => {
    vi.stubEnv('HANDOFF_EARLY_GOODBYE', 'on');
    const { orchestrator, ferni } = await startCall();
    unregister = registerEarlyGoodbye(
      SESSION,
      earlyGoodbyeCall(orchestrator, SESSION, () => undefined)
    );
    expect(await sayGoodbyeEarly(SESSION, 'peter-john')).toBe(true);
    expect(ferni.mock.calls.map(([text]) => text)).toEqual([WRITTEN]);
  });

  it('on: an early goodbye is dropped when a handoff starts while it is written', async () => {
    vi.stubEnv('HANDOFF_EARLY_GOODBYE', 'on');
    const { orchestrator, ferni } = await startCall();
    let held = false;
    unregister = registerEarlyGoodbye(
      SESSION,
      earlyGoodbyeCall(orchestrator, SESSION, () => undefined, { held: () => held })
    );
    generateContent.mockImplementation(async () => {
      held = true;
      return { response: { text: () => WRITTEN } };
    });
    expect(await sayGoodbyeEarly(SESSION, 'peter-john')).toBe(false);
    expect(ferni).not.toHaveBeenCalled();
  });

  it('on: a slower goodbye for the first teammate is not said after the second one', async () => {
    vi.stubEnv('HANDOFF_EARLY_GOODBYE', 'on');
    const { orchestrator, ferni } = await startCall();
    unregister = registerEarlyGoodbye(
      SESSION,
      earlyGoodbyeCall(orchestrator, SESSION, () => undefined)
    );
    let finishPeter = (): void => undefined;
    const peterWritten = new Promise<void>((resolve) => {
      finishPeter = resolve;
    });
    generateContent.mockImplementationOnce(async () => {
      await peterWritten;
      return { response: { text: () => WRITTEN } };
    });
    generateContent.mockResolvedValue({ response: { text: () => "Here's Maya." } });
    const peter = sayGoodbyeEarly(SESSION, 'peter-john');
    await vi.waitFor(() => expect(generateContent).toHaveBeenCalledTimes(1));
    expect(await sayGoodbyeEarly(SESSION, 'maya-santos')).toBe(true);
    finishPeter();
    expect(await peter).toBe(false);
    expect(ferni.mock.calls.map(([text]) => text)).toEqual(["Here's Maya."]);
  });

  it("off: overlapping early goodbyes keep today's order, each line ready at once", async () => {
    vi.stubEnv('HANDOFF_OWN_WORDS', 'off');
    vi.stubEnv('HANDOFF_EARLY_GOODBYE', 'on');
    const { orchestrator, ferni } = await startCall();
    unregister = registerEarlyGoodbye(
      SESSION,
      earlyGoodbyeCall(orchestrator, SESSION, () => undefined)
    );
    await Promise.all([
      sayGoodbyeEarly(SESSION, 'peter-john'),
      sayGoodbyeEarly(SESSION, 'maya-santos'),
    ]);
    const [first, second] = ferni.mock.calls.map(([text]) => text);
    expect(HANDOFF_BANTER.ferni['peter-john']).toContain(first);
    expect(HANDOFF_BANTER.ferni['maya-santos']).toContain(second);
  });
});
