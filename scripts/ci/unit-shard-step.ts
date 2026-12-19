/**
 * Reads the steps of ci.yml's test-unit-shard job as text, for the tests that pin them
 * (ci-always-runs-fs-ratchets.test.ts, ci-writes-generated-lists-first.test.ts).
 *
 * @module scripts/ci/unit-shard-step
 */

/** The steps of the test-unit-shard job, each as its lines without comments. Throws if the job is missing. */
export function unitShardSteps(yml: string): string[][] {
  const lines = yml.split('\n');
  const job = lines.findIndex((l) => l === '  test-unit-shard:');
  if (job === -1) throw new Error('no test-unit-shard job in ci.yml');
  const jobEnd = lines.findIndex((l, i) => i > job && /^ {2}[\w-]+:\s*$/.test(l));
  const body = lines.slice(job, jobEnd === -1 ? undefined : jobEnd);
  const starts = body.flatMap((l, i) => (/^ {6}- name: /.test(l) ? [i] : []));
  return starts.map((at, n) =>
    body.slice(at, starts[n + 1]).filter((l) => l.trim() !== '' && !/^\s*#/.test(l))
  );
}

/** The named step of the test-unit-shard job, as its lines. Throws if the job or step is missing. */
export function unitShardStep(yml: string, name: string): string[] {
  const step = unitShardSteps(yml).find((s) => s[0]!.trim() === `- name: ${name}`);
  if (!step) throw new Error(`no "${name}" step in the test-unit-shard job`);
  return step;
}
