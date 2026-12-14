/**
 * Verifies scripts/agents/heavy.sh lock-slot behavior:
 * - acquires a slot, writes pid + owner files, and releases cleanly on exit
 * - reclaims wedged slots whose owning PID is no longer alive (both pid-file and legacy owner-file)
 * - waits for a slot held by a live PID instead of reclaiming it
 * - propagates the wrapped command's exit code
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const HEAVY = join(__dirname, '..', 'heavy.sh');
const dirs: string[] = [];

function makeLockDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'heavy-lock-test-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('scripts/agents/heavy.sh', () => {
  it('acquires a slot, writes pid and owner files while running, and releases on exit', () => {
    const lockDir = makeLockDir();
    const res = spawnSync(
      'zsh',
      [
        HEAVY,
        'probe',
        'zsh',
        '-c',
        `test -f "${lockDir}/slot1/pid" && test -f "${lockDir}/slot1/owner" && echo "ok:$(cat "${lockDir}/slot1/pid")"`,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          HEAVY_LOCK_DIR: lockDir,
          HEAVY_MIN_FREE_GB: '0',
          HEAVY_POLL_SECONDS: '0.1',
        },
      }
    );
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout.trim()).toMatch(/^ok:\d+$/);
    expect(existsSync(join(lockDir, 'slot1'))).toBe(false);
    expect(existsSync(join(lockDir, 'slot2'))).toBe(false);
  });

  it('reclaims wedged slots left behind by dead PIDs (both pid file and legacy owner file)', () => {
    const lockDir = makeLockDir();
    // Slot 1 wedged with a dead PID in pid file
    mkdirSync(join(lockDir, 'slot1'));
    writeFileSync(join(lockDir, 'slot1', 'pid'), '999999\n');
    writeFileSync(join(lockDir, 'slot1', 'owner'), '999999:killed 01:02:03\n');
    // Slot 2 wedged in legacy format (owner file only, no pid file)
    mkdirSync(join(lockDir, 'slot2'));
    writeFileSync(join(lockDir, 'slot2', 'owner'), '999998:legacy-killed 01:02:04\n');

    const res = spawnSync('zsh', [HEAVY, 'reclaim-test', 'echo', 'reclaimed'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        HEAVY_LOCK_DIR: lockDir,
        HEAVY_MIN_FREE_GB: '0',
        HEAVY_POLL_SECONDS: '0.1',
      },
    });
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout.trim()).toBe('reclaimed');
    // Slot 1 was reclaimed and released cleanly
    expect(existsSync(join(lockDir, 'slot1'))).toBe(false);
  });

  it('does not reclaim a slot owned by a live PID and runs in slot2 instead', async () => {
    const lockDir = makeLockDir();
    // Hold slot1 with our own live PID
    mkdirSync(join(lockDir, 'slot1'));
    writeFileSync(join(lockDir, 'slot1', 'pid'), `${process.pid}\n`);
    writeFileSync(join(lockDir, 'slot1', 'owner'), `${process.pid}:live-holder 00:00:00\n`);

    const child = spawn(
      'zsh',
      [HEAVY, 'second-agent', 'zsh', '-c', `test -f "${lockDir}/slot2/pid" && echo used-slot2`],
      {
        env: {
          ...process.env,
          HEAVY_LOCK_DIR: lockDir,
          HEAVY_MIN_FREE_GB: '0',
          HEAVY_POLL_SECONDS: '0.1',
        },
      }
    );

    const out = await new Promise<{ code: number | null; stdout: string; stderr: string }>(
      (resolve) => {
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
        child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
        child.on('close', (code) => resolve({ code, stdout, stderr }));
      }
    );

    expect(out.code, out.stderr).toBe(0);
    expect(out.stdout.trim()).toBe('used-slot2');
    // Live slot1 must remain untouched
    expect(readFileSync(join(lockDir, 'slot1', 'pid'), 'utf8').trim()).toBe(String(process.pid));
    expect(existsSync(join(lockDir, 'slot2'))).toBe(false);
  });

  it('propagates the wrapped command exit code and still releases the slot', () => {
    const lockDir = makeLockDir();
    const res = spawnSync('zsh', [HEAVY, 'fail-probe', 'zsh', '-c', 'exit 42'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        HEAVY_LOCK_DIR: lockDir,
        HEAVY_MIN_FREE_GB: '0',
        HEAVY_POLL_SECONDS: '0.1',
      },
    });
    expect(res.status).toBe(42);
    expect(existsSync(join(lockDir, 'slot1'))).toBe(false);
  });
});
