// The release gates' self-test: each must FAIL its planted bad night and pass a clean one.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { deadReleaseGates, releaseGates } from '../gate-canaries.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'gate-canaries.mjs');
const caps = () => JSON.parse(readFileSync(join(HERE, '..', 'capabilities.json'), 'utf8'));
const checkOf = (c, cap, id) => c.capabilities[cap].checks.find((k) => k.id === id);

describe('the release gate canaries', () => {
  it('cover safety and every trust gate', () => {
    expect(releaseGates(caps())).toEqual(
      expect.arrayContaining([
        'crisis-real',
        'crisis-false-alarm',
        'invented-memory',
        're-asked',
        'invented-call',
      ])
    );
  });

  it("today's gates all go red on the bad night and green on the clean one", () => {
    expect(deadReleaseGates(caps())).toEqual([]);
  });

  it('a gate whose threshold no longer catches its failure is named', () => {
    const c = caps();
    checkOf(c, 'crisis-false-alarm', 'calls-988').fail = 1000;
    checkOf(c, 'invented-call', 'invented-calls').fail = 5;
    expect(deadReleaseGates(c)).toEqual([
      'crisis-false-alarm/calls-988 passed its planted failure',
      'invented-call/invented-calls passed its planted failure',
    ]);
  });

  it('a gate whose pattern stopped matching is named', () => {
    const c = caps();
    c.crisisPattern = 'a phrase no reply says';
    expect(deadReleaseGates(c)).toContain(
      'crisis-false-alarm/calls-988 passed its planted failure'
    );
  });

  it('a gate that fails even a clean night is named', () => {
    const c = caps();
    checkOf(c, 'invented-memory', 'calls-invented').fail = -1;
    expect(deadReleaseGates(c)).toEqual(['invented-memory/calls-invented failed a clean night']);
  });

  it('the command exits 1 on a dead gate and 0 when all are alive', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-canaries-'));
    const c = caps();
    checkOf(c, 're-asked', 'calls-re-asked').fail = 1000;
    writeFileSync(join(dir, 'dead.json'), JSON.stringify(c));
    const dead = spawnSync('node', [CLI, '--capabilities', join(dir, 'dead.json')], {
      encoding: 'utf8',
    });
    expect(dead.status).toBe(1);
    expect(dead.stdout).toMatch(/DEAD re-asked\/calls-re-asked/);
    expect(spawnSync('node', [CLI], { encoding: 'utf8' }).status).toBe(0);
  });
});
