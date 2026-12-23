/**
 * A team roundtable on a call: the person's turns go to the roundtable instead of the
 * persona's own reply, the personas it picks answer through the call's one session in
 * their own voices, and ending it hands the turns back.
 */
import { EventEmitter } from 'node:events';
import type { Room } from '@livekit/rtc-node';
import { voice } from '@livekit/agents';
import { describe, expect, it, vi } from 'vitest';
import {
  attachRoundtableTurns,
  stopIfRoundtableTurn,
  takeRoundtableTurn,
} from '../roundtable-turns.js';
import { roundtableAgentsForCall, type SpeakingSession } from '../session-roundtable-agents.js';
import type { LoggedLine } from '../../../tests/helpers/log-recorder.js';
import { createGroupVoiceIntegration } from '../voice-integration.js';

// Every log line, so a row can see the persona lookup's "unknown id" warning.
const logged = vi.hoisted(() => ({
  lines: [] as LoggedLine[],
  turn: [] as unknown[],
}));
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const { recordingLogger } = await import('../../../tests/helpers/log-recorder.js');
  const logger = recordingLogger(logged.lines);
  return {
    ...(await importOriginal<object>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});

// No model here: ending a roundtable asks one for a summary and takes its fallback.
vi.mock('../../../services/llm-utils.js', async () =>
  (await import('../../../tests/helpers/no-model.js')).llmUtilsWithNoModel()
);

describe('roundtable turns', () => {
  it("routes this call's turns while attached, and only this call's", async () => {
    const handleUserInput = vi.fn(async () => undefined);
    const detach = attachRoundtableTurns('call-1', { handleUserInput }, () => undefined);

    expect(await takeRoundtableTurn('call-1', '  Maya, thoughts?  ')).toBe(true);
    expect(await takeRoundtableTurn('call-2', 'hello')).toBe(false);
    await expect(
      stopIfRoundtableTurn({ services: { sessionId: 'call-1' } }, 'again')
    ).rejects.toThrow(voice.StopResponse);
    expect(handleUserInput.mock.calls).toEqual([['Maya, thoughts?'], ['again']]);

    detach();
    expect(await takeRoundtableTurn('call-1', 'after')).toBe(false);
    await expect(stopIfRoundtableTurn({ sessionId: 'call-1' }, 'after')).resolves.toBeUndefined();
  });
});

describe('safety first', () => {
  it('a turn with a crisis signal is never taken: the roundtable ends and the persona answers', async () => {
    const handleUserInput = vi.fn(async () => undefined);
    const onCrisis = vi.fn();
    attachRoundtableTurns('call-crisis', { handleUserInput }, onCrisis);

    expect(await takeRoundtableTurn('call-crisis', 'honestly I want to kill myself')).toBe(false);
    // the persona's reply (with the crisis override) goes ahead
    await expect(
      stopIfRoundtableTurn({ sessionId: 'call-crisis' }, 'honestly I want to kill myself')
    ).resolves.toBeUndefined();
    expect(onCrisis).toHaveBeenCalledTimes(1);
    expect(handleUserInput).not.toHaveBeenCalled();
    expect(await takeRoundtableTurn('call-crisis', 'ok')).toBe(false); // detached
  });
});

describe('a crisis mid-line', () => {
  it('a line still being written when the roundtable ends for a crisis is never spoken', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const room = new EventEmitter() as EventEmitter & { localParticipant: unknown };
    room.localParticipant = {
      identity: 'agent',
      publishData: async (data: Uint8Array) => {
        sent.push(JSON.parse(new TextDecoder().decode(data)));
      },
    };
    const spoken: string[] = [];
    const session: SpeakingSession = {
      userData: {},
      say: (text) => {
        spoken.push(text);
        return { waitForPlayout: async () => undefined };
      },
      interrupt: vi.fn(),
    };
    const gate: { release?: () => void } = {};
    const write = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          gate.release = () => resolve('Here is my take on it.');
        })
    );
    const { createSessionRoundtableAgents } = await import('../session-roundtable-agents.js');
    const integration = createGroupVoiceIntegration({
      ctx: {} as never,
      room: room as unknown as Room,
      userParticipant: {} as never,
      sessionId: 'call-race',
      createRoundtableAgent: createSessionRoundtableAgents({ session, write }),
    });
    await integration.handleDataChannelMessage({
      type: 'group_roundtable_start',
      personas: ['ferni', 'peter-john'],
    });
    const opening = spoken.length;

    expect(await takeRoundtableTurn('call-race', 'Peter, what should I do?')).toBe(true);
    await vi.waitFor(() => expect(write).toHaveBeenCalled()); // Peter is writing his line
    expect(await takeRoundtableTurn('call-race', 'I want to kill myself')).toBe(false);
    gate.release?.();
    await new Promise((r) => {
      setTimeout(r, 50);
    });

    expect(spoken.slice(opening)).toEqual([]); // nothing after the crisis, not even a goodbye
    expect(sent.map((m) => m.type)).toContain('group_roundtable_ended');
    await integration.cleanup();
  });
});

describe('roundtableAgentsForCall', () => {
  it('is off unless ROUNDTABLE_VOICE=on', () => {
    expect(roundtableAgentsForCall(() => undefined, {})).toBeUndefined();
  });

  it('speaks through whichever session is on the call when the line plays', async () => {
    const said: string[] = [];
    let live: SpeakingSession | undefined;
    const sessionNamed = (name: string): SpeakingSession => ({
      userData: {},
      say: (text) => {
        said.push(`${name}:${text}`);
        return { waitForPlayout: async () => undefined };
      },
    });
    const factory = roundtableAgentsForCall(() => live, { ROUNDTABLE_VOICE: 'on' })!;
    const peter = await factory('peter-john', {} as never);

    live = sessionNamed('first');
    await peter.say('one');
    live = sessionNamed('after-handoff');
    await peter.say('two');
    expect(said).toEqual(['first:one', 'after-handoff:two']);
  });
});

describe('a roundtable through the real integration', () => {
  it('tells the web, opens, answers the person in the named persona’s voice, and hands turns back', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const room = new EventEmitter() as EventEmitter & { localParticipant: unknown };
    room.localParticipant = {
      identity: 'agent',
      publishData: async (data: Uint8Array) => {
        sent.push(JSON.parse(new TextDecoder().decode(data)));
      },
    };
    const spoken: Array<{ text: string; voice: unknown }> = [];
    const session: SpeakingSession = {
      userData: { personaId: 'ferni' },
      say: (text) => {
        spoken.push({ text, voice: session.userData.speakingAs });
        return { waitForPlayout: async () => undefined };
      },
    };
    const write = vi.fn(async (system: string) => `${system.split(' ')[2]} here.`);
    const { createSessionRoundtableAgents } = await import('../session-roundtable-agents.js');
    const integration = createGroupVoiceIntegration({
      ctx: {} as never,
      room: room as unknown as Room,
      userParticipant: {} as never,
      sessionId: 'call-rt',
      createRoundtableAgent: createSessionRoundtableAgents({ session, write }),
    });

    await integration.handleDataChannelMessage({
      type: 'group_roundtable_start',
      personas: ['ferni', 'peter-john', 'maya-habits'],
      topic: 'money',
    });
    expect(sent.map((m) => m.type)).toContain('group_roundtable_started');
    expect(spoken[0]?.voice).toBe('ferni'); // the moderator opens

    // The person speaks: the roundtable takes the turn, and Maya (named) answers as Maya
    expect(await takeRoundtableTurn('call-rt', 'Maya, should I pay the card first?')).toBe(true);
    // Within a second: the roundtable chose Maya, so no 5 s wait for the turn engine's own pick
    await vi.waitFor(() => expect(spoken.some((s) => s.voice === 'maya-santos')).toBe(true));
    expect(session.userData.speakingAs).toBeUndefined(); // cleared after the line
    expect(session.userData.personaId).toBe('ferni');

    // A crisis signal mid-roundtable: it ends, the web is told, the persona takes the turn
    expect(await takeRoundtableTurn('call-rt', "I don't want to be alive anymore")).toBe(false);
    await vi.waitFor(() => expect(sent.map((m) => m.type)).toContain('group_roundtable_ended'));
    await integration.handleDataChannelMessage({ type: 'group_roundtable_end' }); // no-op now
    // No pleasantry before the crisis response
    await vi.waitFor(() =>
      expect(spoken.some((s) => /bringing us all together/.test(s.text))).toBe(false)
    );
    expect(await takeRoundtableTurn('call-rt', 'thanks')).toBe(false); // Ferni answers again
    expect(sent.map((m) => m.type)).toContain('group_roundtable_ended');
    await integration.cleanup();
  });
});

describe('who answers when nobody is named', () => {
  /** The voices that answer one turn in a roundtable of these personas, heard for `settleMs`. */
  async function whoAnswers(
    sessionId: string,
    turn: string,
    personas = ['ferni', 'maya-santos', 'nayan-patel'],
    settleMs = 50
  ): Promise<unknown[]> {
    const room = new EventEmitter() as EventEmitter & { localParticipant: unknown };
    room.localParticipant = { identity: 'agent', publishData: async () => undefined };
    const voices: unknown[] = [];
    const session: SpeakingSession = {
      userData: { personaId: 'ferni' },
      say: () => {
        voices.push(session.userData.speakingAs);
        return { waitForPlayout: async () => undefined };
      },
    };
    const { createSessionRoundtableAgents } = await import('../session-roundtable-agents.js');
    const unusedHere: never = Object.create(null) as never; // job context and caller: not read here
    const integration = createGroupVoiceIntegration({
      ctx: unusedHere,
      room: room as unknown as Room,
      userParticipant: unusedHere,
      sessionId,
      createRoundtableAgent: createSessionRoundtableAgents({
        session,
        write: async () => 'Here is my take.',
      }),
    });
    await integration.handleDataChannelMessage({
      type: 'group_roundtable_start',
      personas,
    });
    const opening = voices.length;
    const linesBefore = logged.lines.length;
    expect(await takeRoundtableTurn(sessionId, turn)).toBe(true);
    await vi.waitFor(() => expect(voices.length).toBeGreaterThan(opening));
    await new Promise((r) => {
      setTimeout(r, settleMs);
    });
    const answered = voices.slice(opening); // before cleanup: the moderator's goodbye is not an answer
    logged.turn = logged.lines.slice(linesBefore).map((line) => line.fields);
    await integration.cleanup();
    return answered;
  }

  it('a routine and sleep line goes to Maya by her canonical id', async () => {
    const turn = 'My morning routine is a mess and my sleep is off.';
    expect(await whoAnswers('call-pick-maya', turn)).toEqual(['maya-santos']);
  });

  it('a purpose and values line goes to Nayan by his canonical id', async () => {
    const turn = 'I keep asking myself about my purpose and my values.';
    expect(await whoAnswers('call-pick-nayan', turn)).toEqual(['nayan-patel']);
  });

  it('a roundtable started with an alias still finds Maya', async () => {
    const turn = 'My morning routine is a mess and my sleep is off.';
    const personas = ['ferni', 'maya-habits'];
    expect(await whoAnswers('call-pick-alias', turn, personas)).toEqual(['maya-santos']);
  });

  it("an id it does not know scores nothing: never Ferni's keywords, no warning per turn", async () => {
    const unknownIdWarning = (fields: unknown) =>
      JSON.stringify(fields ?? {}).includes('unknownId');
    const turn = 'I need some support and help with life overall.'; // Ferni's keywords
    const personas = ['ferni', 'jordan-milestones']; // an old id that is not an alias
    // 600 ms: past the queue's pause before a second responder would speak
    expect(await whoAnswers('call-pick-unknown', turn, personas, 600)).toEqual(['ferni']);
    expect(logged.turn.filter(unknownIdWarning)).toEqual([]);
    // control: the recorder does see the warning (starting the roundtable looks the id up)
    expect(logged.lines.some((line) => unknownIdWarning(line.fields))).toBe(true);
  });

  it('naming Ferni addresses Ferni only, never an agent with an id it does not know', async () => {
    const turn = 'Ferni, what do you make of my week?';
    const personas = ['ferni', 'jordan-milestones'];
    expect(await whoAnswers('call-name-ferni', turn, personas, 600)).toEqual(['ferni']);
  });
});
