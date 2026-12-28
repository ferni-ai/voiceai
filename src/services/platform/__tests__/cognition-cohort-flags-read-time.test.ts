/**
 * The thinking flags a cohort may set (DELIBERATION, CALLER_WORDS_LAST, ...) reach their
 * readers for one caller: each is read from process.env at persona setup or on a turn, after
 * applyCallerFlags, not when the module loaded. The next caller, in no cohort, gets the
 * agent's own (off) again. This is what lets the nightly arm them per eval caller.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withCallerWordsLast } from '../../../agents/personas/caller-words-last.js';
import { formatNotes } from '../../../agents/personas/notes-before-words.js';
import { Deliberator, deliberationEnabled } from '../../../agents/personas/deliberation.js';
import { deliberationModel } from '../../../agents/personas/deliberation-model.js';
import { startCallSheet } from '../../../agents/multi-agent/call-sheet/index.js';
import {
  COHORT_FLAGS,
  applyCallerFlags,
  applyFlags,
  forgetAgentValues,
  type Cohort,
  type CohortStore,
} from '../cohort-flags.js';
import { COGNITION_COHORT_FLAGS } from '../cognition-cohort-flags.js';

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

beforeEach(() => {
  vi.stubEnv('COHORT_FLAGS', 'on');
  vi.stubEnv('AGENT_MAX_JOBS_PER_WORKER', '');
  for (const flag of COGNITION_COHORT_FLAGS) vi.stubEnv(flag, '');
});

afterEach(() => {
  applyFlags({});
  forgetAgentValues();
  vi.unstubAllEnvs();
});

describe('thinking flags, set by a cohort after import', () => {
  it('are cohort flags, so scripts/cohorts.ts can set them', () => {
    expect(COHORT_FLAGS).toEqual(
      expect.arrayContaining(['DELIBERATION', 'DELIBERATION_DEEP', 'PERSON_MODEL_READ'])
    );
  });

  it('DELIBERATION turns the deliberator on for that caller only (turn-observers installDeliberation)', async () => {
    await callStartsFor(IN_COHORT, { DELIBERATION: 'on' });
    expect(deliberationEnabled()).toBe(true);
    await callStartsFor(NOT_IN_IT, {});
    expect(deliberationEnabled()).toBe(false);
  });

  it('PERSON_MODEL_READ starts the call sheet load for that caller only (call-sheet :135)', async () => {
    await callStartsFor(IN_COHORT, { PERSON_MODEL_READ: 'on' });
    expect(startCallSheet('s-sheet-on', IN_COHORT)).not.toBeNull();
    await callStartsFor(NOT_IN_IT, {});
    expect(startCallSheet('s-sheet-off', NOT_IN_IT)).toBeNull();
  });

  it("CALLER_WORDS_LAST changes that caller's reminder only", async () => {
    const reminder = () => withCallerWordsLast('Keep it short.', 'the garden finally bloomed');
    await callStartsFor(IN_COHORT, { CALLER_WORDS_LAST: 'on' });
    expect(reminder()).toContain('the garden finally bloomed');
    await callStartsFor(NOT_IN_IT, {});
    expect(reminder()).toBe('Keep it short.');
  });

  it("DIRECTOR_NOTES_BEFORE_WORDS relabels that caller's director notes only", async () => {
    const notes = () => formatNotes(['ask about the garden']);
    await callStartsFor(IN_COHORT, { DIRECTOR_NOTES_BEFORE_WORDS: 'on' });
    expect(notes()).toContain('written before their latest words');
    await callStartsFor(NOT_IN_IT, {});
    expect(notes()).not.toContain('written before their latest words');
  });

  it('DELIBERATION_DEEP picks the deep model for that caller only', async () => {
    await callStartsFor(IN_COHORT, { DELIBERATION_DEEP: 'on' });
    expect(deliberationModel().model).toBe('gemini-3.1-pro-preview');
    await callStartsFor(NOT_IN_IT, {});
    expect(deliberationModel().model).toBe('gemini-3.5-flash');
  });

  it("DELIBERATION_DEEP: a cohort caller's deliberator keeps its 45s wait after the next caller's flags", async () => {
    const weighty = [
      { speaker: 'user' as const, text: "I got the offer in Denver, it's more money and the job I always said I wanted, but my mom just moved in with us and I keep putting off telling her." }, // prettier-ignore
      { speaker: 'ferni' as const, text: 'Huh, Denver.' },
    ];
    await callStartsFor(IN_COHORT, { DELIBERATION_DEEP: 'on' });
    const d = new Deliberator({ sessionId: 's-deep', think: async () => new Promise(() => {}) });
    await callStartsFor(NOT_IN_IT, {});
    vi.useFakeTimers();
    try {
      void d.observe(weighty, null);
      await vi.advanceTimersByTimeAsync(16_000);
      expect(d.summary().failed).toBe(0);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(d.summary().failed).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
