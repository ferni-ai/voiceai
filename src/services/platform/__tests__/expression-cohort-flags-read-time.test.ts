/**
 * The voice-expression flags a cohort may set (LIVING_BACKCHANNEL_V2, HUMAN_SPONTANEOUS_SPEECH,
 * NATURAL_COURSE_CHANGE, NAME_FALLING_SPLIT) reach their real readers for one caller: each is
 * read from process.env when a sound or line is due, after applyCallerFlags, not when the
 * module loaded. The next caller, in no cohort, gets the agent's own (off) again.
 */
import { ReadableStream } from 'node:stream/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pickContextualBackchannel } from '../../../agents/integrations/backchannel-context.js';
import { createToolWait } from '../../../agents/multi-agent/never-silent-tool-wait.js';
import { getBargeInAcknowledgment } from '../../../speech/graceful-interrupt/speech-wrapper.js';
import { withFallingVocative } from '../../../speech/tts-gateway/name-intonation.js';
import {
  COHORT_FLAGS,
  applyCallerFlags,
  applyFlags,
  forgetAgentValues,
  missingPrerequisites,
  type Cohort,
  type CohortStore,
} from '../cohort-flags.js';
import { EXPRESSION_COHORT_FLAGS } from '../expression-cohort-flags.js';

const IN_COHORT = 'uid-cohort-fixture';
const NOT_IN_IT = 'uid-no-cohort-fixture';

async function callStartsFor(userId: string, flags: Record<string, string>): Promise<void> {
  const cohort: Cohort = { id: 'nightly-arm', enabled: true, flags };
  const store: CohortStore = {
    cohortsFor: async (u) => (u === IN_COHORT ? [cohort] : []),
    overridesFor: async () => ({}),
    sampledCohorts: async () => [],
  };
  await applyCallerFlags(userId, { store });
}

/** The line a tool wait says once its timer fires, as a live call would hear it. */
function toolWaitLine(sessionKey: string): string | undefined {
  let fire: (() => void) | undefined;
  const said: string[] = [];
  const wait = createToolWait({
    session: { agentState: 'thinking', userState: 'listening', say: (t) => said.push(t) },
    mode: 'on',
    waitMs: 10,
    personaId: () => 'alex-chen',
    grave: () => false,
    sessionKey,
    log: () => {},
    setTimer: (fn) => {
      fire = fn;
      return 0 as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: () => {},
  });
  wait.start();
  fire?.();
  return said[0];
}

async function spoken(text: string): Promise<string> {
  let out = '';
  for await (const chunk of withFallingVocative(
    new ReadableStream<string>({
      start(c) {
        c.enqueue(text);
        c.close();
      },
    }),
    process.env,
    'Seth'
  )) {
    out += String(chunk);
  }
  return out;
}

beforeEach(() => {
  vi.stubEnv('COHORT_FLAGS', 'on');
  vi.stubEnv('AGENT_MAX_JOBS_PER_WORKER', '');
  for (const flag of EXPRESSION_COHORT_FLAGS) vi.stubEnv(flag, '');
  vi.stubEnv('BARGE_IN_ACK_WORDS', '');
});

afterEach(() => {
  applyFlags({});
  forgetAgentValues();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('voice-expression flags, set by a cohort after import', () => {
  it('are cohort flags, so scripts/cohorts.ts and the nightly arm can set them', () => {
    expect(COHORT_FLAGS).toEqual(expect.arrayContaining([...EXPRESSION_COHORT_FLAGS]));
  });

  it('LIVING_BACKCHANNEL_V2 gives that caller the persona pool only', async () => {
    const pick = () =>
      pickContextualBackchannel(
        'and then we went to the store and',
        false,
        null,
        () => 0,
        'alex-chen'
      );
    await callStartsFor(IN_COHORT, { LIVING_BACKCHANNEL_V2: 'on' });
    expect(pick()).toBe('Got it'); // Alex's own narrative pool
    await callStartsFor(NOT_IN_IT, {});
    expect(pick()).toBe('Mm-hmm'); // the shared pool
  });

  it("HUMAN_SPONTANEOUS_SPEECH gives that caller's tool wait the persona line only", async () => {
    await callStartsFor(IN_COHORT, { HUMAN_SPONTANEOUS_SPEECH: 'on' });
    const persona = toolWaitLine('s-spont-on');
    expect(persona).toBeDefined();
    expect(persona).not.toBe('Still on it, one sec.');
    await callStartsFor(NOT_IN_IT, {});
    expect(toolWaitLine('s-spont-off')).toBe('Still on it, one sec.');
  });

  it('NATURAL_COURSE_CHANGE swaps the floor-yield for a course-change ack for that caller only', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const ack = (sid: string) =>
      getBargeInAcknowledgment('ferni', 'hard', process.env, sid)
        .replace(/<[^>]+>/g, '')
        .trim();
    await callStartsFor(IN_COHORT, { BARGE_IN_ACK_WORDS: 'on', NATURAL_COURSE_CHANGE: 'on' });
    expect(['Oh, right.', 'Okay, got it.', 'Ah, I see.']).toContain(ack('s-course-on'));
    await callStartsFor(NOT_IN_IT, {});
    expect(ack('s-course-off')).toBe(''); // the agent's own: no ack words at all
  });

  it('NATURAL_COURSE_CHANGE needs BARGE_IN_ACK_WORDS', () => {
    expect(missingPrerequisites({ NATURAL_COURSE_CHANGE: 'on' })).toEqual([
      'NATURAL_COURSE_CHANGE needs BARGE_IN_ACK_WORDS',
    ]);
    expect(missingPrerequisites({ NATURAL_COURSE_CHANGE: 'on', BARGE_IN_ACK_WORDS: 'on' })).toEqual(
      []
    );
  });

  it("NAME_FALLING_SPLIT ends that caller's opening name with a full stop only", async () => {
    vi.stubEnv('NAME_FALLING_INTONATION', 'on'); // the agent's own prerequisite
    await callStartsFor(IN_COHORT, { NAME_FALLING_SPLIT: 'on' });
    expect(await spoken('Seth, that sounds great.')).toBe('Seth. That sounds great.');
    await callStartsFor(NOT_IN_IT, {});
    expect(await spoken('Seth, that sounds great.')).toBe('Seth, that sounds great.');
  });
});
