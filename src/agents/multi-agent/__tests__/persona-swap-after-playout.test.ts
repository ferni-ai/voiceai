/**
 * HANDOFF_SWAP_AFTER_PLAYOUT (#4784): the SDK swaps a tool's handoff in only once the
 * tool call's reply has played. On dev (nightly, 2026-12-05) a long goodbye used up the 8 s
 * swap deadline, the handoff was given up while Ferni was still talking, and the SDK then
 * swapped the teammate in anyway: the rest of the call ran on her Agent in Ferni's voice.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { swapPersona } from '../persona-swap.js';

const log = vi.hoisted(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('../../../utils/safe-logger.js', () => ({ getLogger: () => log, createLogger: () => log }));

interface FakeAgent {
  name: string;
  chatCtx: { copy: () => unknown };
  updateChatCtx: (ctx: unknown) => Promise<void>;
}

const agentFor = (name: string): FakeAgent => ({
  name,
  chatCtx: { copy: () => ({ talk: 'so far' }) },
  updateChatCtx: async () => undefined,
});

/** As @livekit/agents AgentSession: updateAgent queues a transition; agentState says who talks */
/** `transition` runs the SDK's swap to an agent; `live` is the agent whose transition finished. */
function callSession(transition: (agent: FakeAgent) => Promise<void> = async () => undefined) {
  const session = {
    agentState: 'listening',
    _closing: false,
    swappedTo: [] as string[],
    updateActivityTask: undefined as { result: Promise<void> } | undefined,
    current: undefined as FakeAgent | undefined,
    live: undefined as FakeAgent | undefined,
    get currentAgent() {
      return session.current ?? agentFor('none');
    },
    updateAgent(agent: FakeAgent) {
      session.current = agent;
      session.swappedTo.push(agent.name);
      const previous = session.updateActivityTask?.result.catch(() => undefined);
      session.updateActivityTask = {
        result: (async () => {
          await previous;
          await transition(agent);
          session.live = agent;
        })(),
      };
    },
  };
  return session;
}

type Session = ReturnType<typeof callSession>;

function persona(session: Session, personaId: string, userData: { personaId?: string }) {
  const record = {
    id: personaId,
    personaId,
    session,
    userData,
    agent: agentFor(personaId),
    ownsSession: personaId === 'ferni',
    released: false,
    release: async () => {
      record.released = true;
    },
  };
  return record;
}

function call(transition?: (agent: FakeAgent) => Promise<void>) {
  const session = callSession(transition);
  const userData = { personaId: 'ferni' };
  const ferni = persona(session, 'ferni', userData);
  const maya = persona(session, 'maya-santos', userData);
  session.current = session.live = ferni.agent;
  return { session, userData, ferni, maya };
}

const later = (ms: number, fn: () => void) => setTimeout(fn, ms);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

const swapBackFailed = () =>
  log.error.mock.calls.filter((c) => c[1] === 'HANDOFF_SWAP_BACK_FAILED');

describe('a handoff whose goodbye plays past the swap timeout', () => {
  it('waits for the reply to finish, and the SDK swap completes the handoff', async () => {
    vi.stubEnv('HANDOFF_SWAP_AFTER_PLAYOUT', 'on');
    const { session, userData, ferni, maya } = call();
    session.agentState = 'speaking'; // Ferni's reply and goodbye, still playing
    const swap = swapPersona(
      ferni as never,
      maya,
      () => undefined,
      (agent) => {
        later(120, () => {
          session.agentState = 'listening'; // the reply ends; the SDK runs the tool's handoff
          session.updateAgent(agent as never);
        });
      },
      50
    );

    await expect(swap).resolves.toBeUndefined();
    expect(session.swappedTo).toEqual(['maya-santos']);
    expect(userData.personaId).toBe('maya-santos');
  });

  it('a reply that never ends still gives up, at four timeouts', async () => {
    vi.stubEnv('HANDOFF_SWAP_AFTER_PLAYOUT', 'on');
    const { session, ferni, maya } = call();
    session.agentState = 'speaking';
    const started = Date.now();
    await expect(
      swapPersona(
        ferni as never,
        maya,
        () => undefined,
        () => undefined,
        30
      )
    ).rejects.toThrow(/didn't swap within 30ms/);
    const waited = Date.now() - started;
    expect(waited).toBeGreaterThanOrEqual(110);
    expect(waited).toBeLessThan(400);
    expect(maya.released).toBe(true);
  });

  it('with the flag off it gives up at the timeout while Ferni still talks, as before', async () => {
    const { session, userData, ferni, maya } = call();
    session.agentState = 'speaking';
    const swap = swapPersona(
      ferni as never,
      maya,
      () => undefined,
      (agent) => {
        later(120, () => session.updateAgent(agent as never));
      },
      50
    );

    await expect(swap).rejects.toThrow(/didn't swap within 50ms/);
    expect(userData.personaId).toBe('ferni');
  });
});

describe('a swap the SDK makes after the handoff was given up', () => {
  it('is swapped back, so the call stays on Ferni in his own voice', async () => {
    vi.stubEnv('HANDOFF_SWAP_AFTER_PLAYOUT', 'on');
    const { session, userData, ferni, maya } = call();
    const swap = swapPersona(
      ferni as never,
      maya,
      () => undefined,
      (agent) => {
        later(60, () => session.updateAgent(agent as never)); // the tool's handoff, still pending
      },
      30
    );

    await expect(swap).rejects.toThrow(/didn't swap within 30ms/);
    await vi.waitFor(() => expect(session.swappedTo).toEqual(['maya-santos', 'ferni']));
    expect(session.currentAgent).toBe(ferni.agent);
    expect(userData.personaId).toBe('ferni');
    expect(maya.released).toBe(true);
  });

  it("a swap back that fails is tried again, so the agent running is Ferni's, under his id", async () => {
    vi.stubEnv('HANDOFF_SWAP_AFTER_PLAYOUT', 'on');
    let ferniStarts = 0;
    const { session, userData, ferni, maya } = call(async (agent) => {
      if (agent.name === 'ferni' && (ferniStarts += 1) === 1) throw new Error('swap back failed');
    });
    const swap = swapPersona(
      ferni as never,
      maya,
      () => undefined,
      (agent) => {
        later(60, () => session.updateAgent(agent as never));
      },
      30
    );

    await expect(swap).rejects.toThrow(/didn't swap within 30ms/);
    await vi.waitFor(() => expect(session.swappedTo).toEqual(['maya-santos', 'ferni', 'ferni']));
    await vi.waitFor(() => expect(session.live).toBe(ferni.agent));
    expect(session.currentAgent).toBe(ferni.agent);
    expect(userData.personaId).toBe('ferni'); // the id and voice match the agent running
    expect(swapBackFailed()).toEqual([]);
  });

  it('a swap back that keeps failing is tried twice, not forever', async () => {
    vi.stubEnv('HANDOFF_SWAP_AFTER_PLAYOUT', 'on');
    const { session, ferni, maya } = call(async (agent) => {
      if (agent.name === 'ferni') throw new Error('swap back failed');
    });
    const swap = swapPersona(
      ferni as never,
      maya,
      () => undefined,
      (agent) => {
        later(60, () => session.updateAgent(agent as never));
      },
      30
    );

    await expect(swap).rejects.toThrow(/didn't swap within 30ms/);
    await vi.waitFor(() => expect(session.swappedTo).toEqual(['maya-santos', 'ferni', 'ferni']));
    await new Promise((r) => {
      setTimeout(r, 150);
    });
    expect(session.swappedTo).toEqual(['maya-santos', 'ferni', 'ferni']);
    // one error-level event, persona ids only, so the double fault shows in logs and the nightly
    expect(swapBackFailed()).toEqual([
      [{ fromPersonaId: 'ferni', toPersonaId: 'maya-santos' }, 'HANDOFF_SWAP_BACK_FAILED'],
    ]);
  });

  it('is left alone once the call is ending', async () => {
    vi.stubEnv('HANDOFF_SWAP_AFTER_PLAYOUT', 'on');
    const { session, ferni, maya } = call();
    const swap = swapPersona(
      ferni as never,
      maya,
      () => undefined,
      (agent) => {
        later(60, () => session.updateAgent(agent as never));
      },
      30
    );

    await expect(swap).rejects.toThrow(/didn't swap within 30ms/);
    session._closing = true;
    await new Promise((r) => {
      setTimeout(r, 150);
    });
    expect(session.swappedTo).toEqual(['maya-santos']);
  });
});
