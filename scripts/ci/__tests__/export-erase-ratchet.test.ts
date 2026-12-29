/**
 * The export and erase ratchet holds account deletion's store list and the export's together,
 * and keeps the unclassified list shrink-only against origin/main's copy. The CLI rows run the
 * script with a stub git, as the Firestore database ratchet's test does.
 */
import { spawnSync } from 'child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { delimiter, join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BASELINE,
  currentStores,
  grown,
  mismatches,
  parseList,
  type Stores,
} from '../export-erase-ratchet.js';

const list = parseList(JSON.parse(readFileSync(BASELINE, 'utf8')), 'list');
const NEW = 'new_store[userId]';

function withStores(add: { erased?: string[]; exported?: string[] }): Stores {
  const now = currentStores();
  return {
    erased: new Set([...now.erased, ...(add.erased ?? [])]),
    exported: new Set([...now.exported, ...(add.exported ?? [])]),
    neverExported: now.neverExported,
  };
}

describe('export and account deletion cover the same stores', () => {
  it('agree in the repo: every erased store is exported, never exported by kind, or listed', () => {
    expect(mismatches(currentStores(), list)).toEqual([]);
  });

  it('exports pending_actions, so it is not on the list', () => {
    expect(currentStores().exported.has('pending_actions[userId]')).toBe(true);
    expect(list).not.toContain('pending_actions[userId]');
  });

  it('never exports gdpr_exports by kind (an export would carry the last one), so it is not listed', () => {
    const stores = currentStores();
    expect(stores.erased.has('gdpr_exports[userId]')).toBe(true);
    expect(stores.neverExported.has('gdpr_exports[userId]')).toBe(true);
    expect(stores.exported.has('gdpr_exports[userId]')).toBe(false);
    expect(list).not.toContain('gdpr_exports[userId]');
  });

  it('fails a new erased store that is neither exported nor listed', () => {
    expect(mismatches(withStores({ erased: [NEW] }), list)).toEqual([
      `${NEW}: deletion empties it, but the export neither reads nor lists it.`,
    ]);
  });

  it('fails a listed store that is exported, a listed store not erased, and a duplicate', () => {
    const exported = list[0] ?? '';
    expect(mismatches(withStores({ exported: [exported] }), list)).toEqual([
      `${exported}: exported now, so drop it from the list.`,
    ]);
    expect(mismatches(currentStores(), [...list, NEW])).toEqual([
      `${NEW}: listed, but deletion no longer empties it.`,
    ]);
    expect(mismatches(currentStores(), [...list, list[1] ?? ''])).toEqual([
      'the list names a store twice.',
    ]);
  });

  it('fails an exported store that deletion leaves behind', () => {
    expect(mismatches(withStores({ exported: [NEW] }), list)).toEqual([
      `${NEW}: exported, but deletion leaves it behind.`,
    ]);
  });
});

describe("the unclassified list only shrinks against origin/main's copy", () => {
  it('fails a new erased store added to the list too', () => {
    const next = [...list, NEW];
    expect(mismatches(withStores({ erased: [NEW] }), next)).toEqual([]);
    expect(grown(list, next)).toEqual([
      `${NEW}: not on origin/main's list. Export it or classify it instead.`,
    ]);
  });

  it('passes an entry removed once its store is exported', () => {
    const [first, ...rest] = list;
    expect(mismatches(withStores({ exported: [first ?? ''] }), rest)).toEqual([]);
    expect(grown(list, rest)).toEqual([]);
  });
});

describe('the CLI against origin/main', () => {
  let bin: string | undefined;
  afterEach(() => {
    if (bin) rmSync(bin, { recursive: true, force: true });
    bin = undefined;
  });

  /** Runs the script in CI mode with a stub git whose `case` arms are given ($BIN = its dir). */
  function run(
    arms: string[],
    mainList?: string[]
  ): { status: number | null; stdout: string; stderr: string } {
    bin = mkdtempSync(join(tmpdir(), 'export-erase-ratchet-'));
    if (mainList) writeFileSync(join(bin, 'main.json'), JSON.stringify(mainList));
    const dir = bin;
    const body = arms.map((arm) => arm.replace('$BIN', dir));
    writeFileSync(join(bin, 'git'), ['#!/bin/sh', 'case "$1" in', ...body, 'esac', ''].join('\n'));
    chmodSync(join(bin, 'git'), 0o755);
    return spawnSync(
      process.execPath,
      ['--import', 'tsx', join(__dirname, '..', 'export-erase-ratchet.ts')],
      {
        env: { ...process.env, CI: '1', PATH: `${bin}${delimiter}${process.env.PATH ?? ''}` },
        encoding: 'utf8',
        // spawnSync blocks the worker, so vitest's timeout can't stop a hung run.
        timeout: 60_000,
        killSignal: 'SIGKILL',
      }
    );
  }
  const REV = '  rev-parse) echo 1111111111111111111111111111111111111111 ;;';

  const LISTED =
    '  ls-tree) printf \'100644 blob 2222222222222222222222222222222222222222\\t%s\\n\' "$4" ;;';

  it("fails an entry that origin/main's list does not have", () => {
    const [first, ...rest] = list;
    const out = run([REV, LISTED, '  show) cat "$BIN/main.json" ;;'], rest);
    expect(out.stderr).toContain(`${first ?? ''}: not on origin/main's list.`);
    expect(out.status).toBe(1);
  }, 60_000);

  it("passes when the list matches origin/main's", () => {
    const out = run([REV, LISTED, '  show) cat "$BIN/main.json" ;;'], list);
    expect(out.stdout).toContain(`origin/main's ${list.length}.`);
    expect(out.status).toBe(0);
  }, 60_000);

  it('fails closed when main lists the file but it cannot be read', () => {
    const out = run([REV, LISTED, '  *) echo "fatal: stub cannot read $2" >&2; exit 128 ;;']);
    expect(out.stderr).toContain("❌ Could not read origin/main's list:");
    expect(out.stderr).toContain('stub cannot read origin/main:scripts/ci/export-unclassified');
    expect(out.status).toBe(1);
  }, 60_000);

  it('fails when origin/main is not fetched', () => {
    const out = run(['  *) exit 1 ;;']);
    expect(out.stderr).toContain('origin/main is not fetched');
    expect(out.status).toBe(1);
  }, 60_000);

  it('passes, saying so, when main has no list yet', () => {
    const out = run([REV, '  ls-tree) ;;']);
    expect(out.stdout).toContain('baseline introduced');
    expect(out.status).toBe(0);
  }, 60_000);
});
