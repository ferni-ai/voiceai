/**
 * The thinking flags a cohort may set (DELIBERATION, PERSON_MODEL_READ) reach their
 * readers for one caller: each is read from process.env when a persona is set up, after
 * applyCallerFlags, not when the module loaded. The next caller, in no cohort, gets the
 * agent's own (off) again. This is what lets the nightly arm them per eval caller.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deliberationEnabled } from '../../../agents/personas/deliberation.js';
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
    expect(COHORT_FLAGS).toEqual(expect.arrayContaining(['DELIBERATION', 'PERSON_MODEL_READ']));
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
});
