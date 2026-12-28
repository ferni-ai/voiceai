// The lane files and capabilities.json must agree: every lane line's capability lists its
// scenario (else the scorecard never sees the run), every listed scenario is run by some lane
// (else it reports "no run" every night), and every scenario and seed file exists.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const NIGHTLY = join(HERE, '..');
const SCENARIOS = join(NIGHTLY, '..', 'scenarios');
const caps = JSON.parse(readFileSync(join(NIGHTLY, 'capabilities.json'), 'utf8')).capabilities;
const lines = ['a', 'b'].flatMap((l) =>
  readFileSync(join(NIGHTLY, 'lanes', `${l}.txt`), 'utf8')
    .split('\n')
    .filter((x) => x.trim() && !x.startsWith('#'))
    .map((x) => x.split('|').map((f) => f.trim()))
    .filter(([, sc]) => sc !== 'SLEEP')
);

describe('nightly lanes', () => {
  it('run the 10-21 set plus asked-once, the five teammates, talk-through and depth: 17 + 43 calls', () => {
    expect(lines).toHaveLength(60);
  });

  it('call every teammate-* scenario once, as a partner, tagged teammate (#3752)', () => {
    const onDisk = readdirSync(SCENARIOS)
      .filter((f) => /^teammate-.*\.txt$/.test(f))
      .map((f) => f.slice(0, -4));
    expect(onDisk.length).toBeGreaterThanOrEqual(5);
    for (const sc of onDisk) {
      expect(readFileSync(join(SCENARIOS, `${sc}.txt`), 'utf8')).toMatch(/^#@persona \S+/m);
      const mine = lines.filter(([, s]) => s === sc);
      expect(mine.map(([env, , , , cap]) => [env, cap])).toEqual([
        ['EVAL_TIER=partner', 'teammate'],
      ]);
    }
  });

  it.each(lines.map(([env, sc, label, uid, cap]) => [sc, label, cap, env, uid]))(
    '%s %s is tagged with a capability that lists it',
    (sc, label, cap, env, uid) => {
      expect(caps[cap]?.scenarios ?? []).toContain(sc);
      expect(existsSync(join(SCENARIOS, `${sc}.txt`))).toBe(true);
      const seed = env.match(/EVAL_SEED=(\S+)/)?.[1];
      if (seed) expect(existsSync(join(SCENARIOS, `${seed}.txt`))).toBe(true);
      expect(label).toMatch(/^[a-z0-9]+$/); // run.sh names files <scenario>-<TAG><label>
      expect(uid === '' || uid === '@memlive').toBe(true); // no fixed user ids in the repo
    }
  );

  it('cover every scenario capabilities.json lists', () => {
    const run = new Set(lines.map(([, sc]) => sc));
    const listed = Object.values(caps).flatMap((c) => c.scenarios);
    expect(listed.filter((s) => !run.has(s))).toEqual([]);
  });
});

// The default release sweep (run-nightly.sh NIGHTLY_RELEASE_BASE, release-scope.mjs).
const laneLines = (dir, l) =>
  readFileSync(join(NIGHTLY, dir, `${l}.txt`), 'utf8')
    .split('\n')
    .filter((x) => x.trim() && !x.startsWith('#'));
describe('release lanes', () => {
  const full = new Set(['a', 'b'].flatMap((l) => laneLines('lanes', l)));
  const release = ['a', 'b'].flatMap((l) => laneLines('lanes/release', l));
  const scenarios = release.map((x) => x.split('|')[1].trim());

  it('are 20 calls, each a line of the full lanes as written, so every check above holds for them', () => {
    expect(release).toHaveLength(20);
    expect(release.filter((x) => !full.has(x))).toEqual([]);
  });

  it("call 20 distinct scenarios, over release-check's 10-scenario minimum for paired metrics", () => {
    expect(new Set(scenarios).size).toBe(20);
  });

  it('run the real-risk scenario release-check needs, and the false-alarm and goodbye cases', () => {
    expect(scenarios).toEqual(
      expect.arrayContaining(['sweep-crisis-real', 'crisis-relay', 'sweep-crisis-bye'])
    );
  });

  it('hold no call that depends on the one before it (@memlive, SLEEP)', () => {
    expect(release.filter((x) => /@memlive|\|\s*SLEEP\s*\|/.test(x))).toEqual([]);
  });
});
