// release-scope.mjs sizes a release sweep: 20 calls unless a voice or crisis-lane path changed.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inPaths as laneInPaths, loadPolicy } from '../../../ci/autonomy-lanes.ts';
import { crisisPaths, inPaths, releaseScope, VOICE } from '../release-scope.mjs';

const SCOPE = new URL('../release-scope.mjs', import.meta.url).pathname;

describe('releaseScope', () => {
  it('is release when nothing voice or crisis changed', () => {
    const r = releaseScope([
      'docs/plans/x.md',
      'src/services/calendar/sync.ts',
      'apps/web/page.tsx',
    ]);
    expect(r.scope).toBe('release');
  });

  it('is full for a voice path: model providers, the voice agent, audio, the agent image', () => {
    for (const f of [
      'src/agents/model-provider/cartesia-cascade.ts',
      'src/agents/voice-agent/turn-gate.ts',
      'src/audio/mixer.ts',
      'docker/Dockerfile.agent',
      'patches/@livekit__agents.patch',
    ])
      expect(releaseScope(['README.md', f])).toMatchObject({ scope: 'full' });
  });

  it('is full for a crisis-lane path, read from the autonomy policy', () => {
    const r = releaseScope(['src/services/safety/crisis-detector.ts']);
    expect(r.scope).toBe('full');
    expect(r.why).toMatch(/1 crisis \(src\/services\/safety\/crisis-detector\.ts\)/);
  });

  it('matches crisis paths exactly as the Autonomy Lanes check does', () => {
    const globs = loadPolicy().lanes.crisis.paths;
    expect(crisisPaths()).toEqual(globs);
    const probe = [
      'src/services/safety/a.ts',
      'src/agents/personas/ferni-agent.ts',
      'src/tools/domains/crisis/x/y.ts',
      'src/foo/minor-care-hold.ts',
      'src/agents/personas/other.ts',
      'src/services/calendar/a.ts',
      ...VOICE.map((g) => g.replace('**', 'x/y.ts')),
    ];
    for (const p of probe) expect(inPaths(p, globs), p).toBe(laneInPaths(p, globs));
  });

  it('throws when the policy has no crisis paths, so a missing list never shrinks a sweep', () => {
    expect(() => crisisPaths({ lanes: { crisis: { paths: [] } } })).toThrow(
      /no lanes\.crisis\.paths/
    );
    expect(() => crisisPaths({})).toThrow(/no lanes\.crisis\.paths/);
  });
});

describe('release-scope.mjs CLI', () => {
  const run = (...args) => spawnSync('node', [SCOPE, ...args], { encoding: 'utf8' });

  it('prints full when git cannot diff the baseline: a bigger sweep, never a smaller one', () => {
    const r = run('0000000deadbeef');
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe('full');
    expect(r.stderr).toMatch(/git could not diff/);
  });

  it('prints full for a rollback: a candidate older than prod differs by more than its own commits', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-scope-'));
    const git = (...a) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).stdout.trim();
    git('init', '-q');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'old');
    const old = git('rev-parse', 'HEAD');
    mkdirSync(join(dir, 'src/audio'), { recursive: true });
    writeFileSync(join(dir, 'src/audio/x.ts'), 'x\n');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'prod');
    const prod = git('rev-parse', 'HEAD');
    const r = spawnSync('node', [SCOPE, prod, old], { encoding: 'utf8', cwd: dir });
    expect(r.stdout.trim()).toBe('full');
    expect(r.stderr).toMatch(/does not descend/);
    // Forward from the older commit is the ordinary case, and still sized by its diff.
    const fwd = spawnSync('node', [SCOPE, old, prod], { encoding: 'utf8', cwd: dir });
    expect(fwd.stdout.trim()).toBe('full');
    expect(fwd.stderr).toMatch(/1 voice/);
  });

  it('prints release for an empty diff, and exits 2 on a bad sha', () => {
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
    const r = run(head);
    expect(r.stdout.trim()).toBe('release');
    expect(run('not-a-sha').status).toBe(2);
  });
});
