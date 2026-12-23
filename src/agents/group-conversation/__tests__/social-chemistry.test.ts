/**
 * ROUNDTABLE_SOCIAL_CHEMISTRY (#6095) on the live roundtable path: the person's turn goes
 * through takeRoundtableTurn -> TeamRoundtable.handleUserInput -> selectRespondingAgents.
 * Off: the pick is main's keyword pick. On: the persona that fits the turn answers.
 * A crisis turn still ends the roundtable before any pick, flag on or off.
 */
import { EventEmitter } from 'node:events';
import type { Room } from '@livekit/rtc-node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { takeRoundtableTurn } from '../roundtable-turns.js';
import { getPersonaId } from '../../../personas/index.js';
import type { LoggedLine } from '../../../tests/helpers/log-recorder.js';
import { chemistryNudge } from '../social-chemistry.js';
import type { SpeakingSession } from '../session-roundtable-agents.js';
import { createGroupVoiceIntegration } from '../voice-integration.js';

// Every log line, so a row can see the persona lookup's "unknown id" warning.
const logged = vi.hoisted(() => ({ lines: [] as LoggedLine[] }));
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

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A roundtable on a call; returns who spoke each line, in order. */
async function roundtableOnCall(sessionId: string) {
  const sent: Array<Record<string, unknown>> = [];
  const room = new EventEmitter() as EventEmitter & { localParticipant: unknown };
  room.localParticipant = {
    identity: 'agent',
    publishData: async (data: Uint8Array) => {
      sent.push(JSON.parse(new TextDecoder().decode(data)) as Record<string, unknown>);
    },
  };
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
    personas: ['ferni', 'alex-chen', 'peter-john'],
  });
  return { integration, voices, sent, opening: voices.length };
}

/** The voices that answered one turn nobody was named in. */
async function whoAnswers(sessionId: string): Promise<unknown[]> {
  const { integration, voices, opening } = await roundtableOnCall(sessionId);
  expect(await takeRoundtableTurn(sessionId, "Let's go over the budget.")).toBe(true);
  await vi.waitFor(() => expect(voices.length).toBeGreaterThan(opening));
  await new Promise((r) => {
    setTimeout(r, 50);
  });
  const answered = voices.slice(opening); // before cleanup: the moderator's goodbye is not an answer
  await integration.cleanup();
  return answered;
}

describe('roundtable chemistry through handleUserInput', () => {
  it("off: main's pick (no keyword clears the bar, so the moderator answers)", async () => {
    expect(await whoAnswers('chem-off')).toEqual(['ferni']);
  });

  it('on: a budget turn goes to Alex, whose strengths fit it', async () => {
    vi.stubEnv('ROUNDTABLE_SOCIAL_CHEMISTRY', 'on');
    expect(await whoAnswers('chem-on')).toEqual(['alex-chen']);
  });

  it('on: a crisis turn still ends the roundtable before anyone is picked', async () => {
    vi.stubEnv('ROUNDTABLE_SOCIAL_CHEMISTRY', 'on');
    const { integration, voices, sent, opening } = await roundtableOnCall('chem-crisis');
    const turn = "I'm so stressed about the budget, I want to kill myself";
    expect(await takeRoundtableTurn('chem-crisis', turn)).toBe(false);
    await vi.waitFor(() => expect(sent.map((m) => m.type)).toContain('group_roundtable_ended'));
    await new Promise((r) => {
      setTimeout(r, 50);
    });
    expect(voices.slice(opening)).toEqual([]); // no roundtable line; the persona answers
    await integration.cleanup();
  });
});

describe('chemistryNudge', () => {
  const on = { ROUNDTABLE_SOCIAL_CHEMISTRY: 'on' };
  it('matches whole words only and reads persona aliases', () => {
    expect(chemistryNudge('maya-habits', 'this week was hard', on)).toBe(0.4);
    expect(chemistryNudge('maya-habits', 'new hardware week', on)).toBe(0);
    expect(chemistryNudge('alex-chen', 'the plan, and I am stressed', on)).toBe(0.4);
    expect(chemistryNudge('ferni', 'the plan, and I am stressed', on)).toBe(0.3);
    expect(chemistryNudge('peter-john', 'the plan, and I am stressed', on)).toBe(0);
  });
  it("is 0 for an id it does not know: never Ferni's fit, no warning", () => {
    const unknownIdWarnings = () =>
      logged.lines.filter((line) => JSON.stringify(line.fields ?? {}).includes('unknownId'));
    const before = unknownIdWarnings().length;
    expect(chemistryNudge('not-a-persona', 'this week was hard', on)).toBe(0); // no alias claims it
    expect(unknownIdWarnings().length).toBe(before);
    // control: the recorder does see the warning when the id is looked up
    getPersonaId('not-a-persona');
    expect(unknownIdWarnings().length).toBe(before + 1);
  });
  it('is 0 with the flag off, whatever the fit', () => {
    expect(chemistryNudge('maya-habits', 'this week was hard', {})).toBe(0);
  });
});
