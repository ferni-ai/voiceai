/**
 * Verifies scripts/agents/heavy.sh lock-slot behavior:
 * - acquires a slot, writes pid + owner files, and releases cleanly on exit
 * - reclaims wedged slots whose owning PID is no longer alive (both pid-file and legacy owner-file)
 * - serializes concurrent stale-slot reclamation so waiters never steal a freshly acquired live slot
 * - waits out the grace window for an uninitialized slot directory (no pid/owner yet)
 * - recovers a stale reclaim lock directory past its TTL
 * - waits for a slot held by a live PID instead of reclaiming it
 * - propagates the wrapped command's exit code
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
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
  for (const dir of dirs.splice(0)) {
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
    mkdirSync(join(lockDir, 'slot1'));
    writeFileSync(join(lockDir, 'slot1', 'pid'), '999999\n');
    writeFileSync(join(lockDir, 'slot1', 'owner'), '999999:killed 01:02:03\n');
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
    expect(existsSync(join(lockDir, 'slot1'))).toBe(false);
  });

  it('does not reclaim a slot owned by a live PID and runs in slot2 instead', async () => {
    const lockDir = makeLockDir();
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
    expect(readFileSync(join(lockDir, 'slot1', 'pid'), 'utf8').trim()).toBe(String(process.pid));
    expect(existsSync(join(lockDir, 'slot2'))).toBe(false);
  });

  it('serializes concurrent waiters racing on a single dead slot without stealing a live lock', async () => {
    const lockDir = makeLockDir();
    // Hold slot2 with our live PID so both concurrent agents must contend for slot1
    mkdirSync(join(lockDir, 'slot2'));
    writeFileSync(join(lockDir, 'slot2', 'pid'), `${process.pid}\n`);
    writeFileSync(join(lockDir, 'slot2', 'owner'), `${process.pid}:live-slot2 00:00:00\n`);
    // Seed slot1 with a dead PID
    mkdirSync(join(lockDir, 'slot1'));
    writeFileSync(join(lockDir, 'slot1', 'pid'), '999997\n');

    const traceFile = join(lockDir, 'trace.log');
    const runAgent = (name: string) =>
      new Promise<{ code: number | null; stderr: string }>((resolve) => {
        const child = spawn(
          'zsh',
          [
            HEAVY,
            name,
            'zsh',
            '-c',
            `echo "start:${name}" >> "${traceFile}"; sleep 0.25; echo "end:${name}" >> "${traceFile}"`,
          ],
          {
            env: {
              ...process.env,
              HEAVY_LOCK_DIR: lockDir,
              HEAVY_MIN_FREE_GB: '0',
              HEAVY_POLL_SECONDS: '0.05',
            },
          }
        );
        let stderr = '';
        child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
        child.on('close', (code) => resolve({ code, stderr }));
      });

    const [a, b] = await Promise.all([runAgent('a'), runAgent('b')]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);

    // Events must not interleave: one agent completes end:<x> before the other starts
    const events = readFileSync(traceFile, 'utf8').trim().split('\n');
    expect(events).toHaveLength(4);
    const [firstEvent, , secondEvent] = events;
    if (firstEvent === undefined || secondEvent === undefined) {
      throw new Error(`expected 4 trace events, got: ${events.join(', ')}`);
    }
    const first = firstEvent.split(':')[1];
    const second = secondEvent.split(':')[1];
    expect(events).toEqual([`start:${first}`, `end:${first}`, `start:${second}`, `end:${second}`]);
    expect(first).not.toBe(second);
    expect(readFileSync(join(lockDir, 'slot2', 'pid'), 'utf8').trim()).toBe(String(process.pid));
    expect(existsSync(join(lockDir, 'slot1'))).toBe(false);
  });

  it('does not reclaim a fresh uninitialized slot directory within the grace window', () => {
    const lockDir = makeLockDir();
    // Fresh slot1 directory with no pid/owner written yet (sibling just ran mkdir)
    mkdirSync(join(lockDir, 'slot1'));

    const res = spawnSync(
      'zsh',
      [HEAVY, 'grace-test', 'zsh', '-c', `test -f "${lockDir}/slot2/pid" && echo used-slot2`],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          HEAVY_LOCK_DIR: lockDir,
          HEAVY_MIN_FREE_GB: '0',
          HEAVY_POLL_SECONDS: '0.1',
          HEAVY_STALE_UNINIT_SECONDS: '30',
        },
      }
    );
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout.trim()).toBe('used-slot2');
    expect(existsSync(join(lockDir, 'slot1'))).toBe(true);
    expect(existsSync(join(lockDir, 'slot2'))).toBe(false);
  });

  it('recovers a stale reclaim lock directory older than its TTL', () => {
    const lockDir = makeLockDir();
    mkdirSync(join(lockDir, 'slot1'));
    writeFileSync(join(lockDir, 'slot1', 'pid'), '999996\n');
    const staleReclaimLock = join(lockDir, '.reclaim.slot1.lock');
    mkdirSync(staleReclaimLock);
    const past = new Date(Date.now() - 120_000);
    utimesSync(staleReclaimLock, past, past);

    const res = spawnSync('zsh', [HEAVY, 'stale-reclaim-lock', 'echo', 'recovered'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        HEAVY_LOCK_DIR: lockDir,
        HEAVY_MIN_FREE_GB: '0',
        HEAVY_POLL_SECONDS: '0.1',
      },
    });
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout.trim()).toBe('recovered');
    expect(existsSync(staleReclaimLock)).toBe(false);
    expect(existsSync(join(lockDir, 'slot1'))).toBe(false);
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
