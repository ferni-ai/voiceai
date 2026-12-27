/**
 * Verifies scripts/deploy-cloud-scheduler.ts includes the between-call coaching
 * jobs (`follow-through` and `pondering`) and that every `/api/jobs/` URI it
 * schedules maps to a live route registered in `JOB_PATHS`.
 */
import { describe, expect, it } from 'vitest';
import { JOB_PATHS } from '../../../src/api/scheduled-jobs/job-paths.js';
import { SCHEDULER_JOBS } from '../../deploy-cloud-scheduler.js';

describe('deploy-cloud-scheduler job definitions', () => {
  it('schedules both follow-through and pondering jobs enabled with matching routes', () => {
    const byName = new Map(SCHEDULER_JOBS.map((j) => [j.name, j]));

    const followThrough = byName.get('follow-through');
    expect(followThrough).toBeDefined();
    expect(followThrough?.enabled).toBe(true);
    expect(new URL(followThrough!.uri).pathname).toBe('/api/jobs/follow-through');

    const pondering = byName.get('pondering');
    expect(pondering).toBeDefined();
    expect(pondering?.enabled).toBe(true);
    expect(new URL(pondering!.uri).pathname).toBe('/api/jobs/pondering');
  });

  it('every /api/jobs/ URI in SCHEDULER_JOBS is registered in JOB_PATHS', () => {
    const unhandled = SCHEDULER_JOBS.map((j) => ({
      name: j.name,
      pathname: new URL(j.uri).pathname,
    })).filter((j) => j.pathname.startsWith('/api/jobs/') && !JOB_PATHS.has(j.pathname));

    expect(unhandled).toEqual([]);
  });
});
