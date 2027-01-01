/**
 * The agent log gives a line its severity from the stream it arrived on (stdout INFO, stderr
 * ERROR), not from its level: on dev, 2026-12-13, every one of our lines read ERROR. A process
 * started the way the worker and the job child start (initializeSdkLogger) sends our lines below
 * error to stdout and keeps error on stderr; one without that setup (a script, a CLI) keeps
 * everything on stderr. Each row runs the real app logger in a process of its own, as deployed
 * (NODE_ENV production, no VITEST), and reads its real stdout and stderr.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const child = fileURLToPath(new URL('./app-log-streams-child.ts', import.meta.url));

interface Run {
  status: number | null;
  out: Array<Record<string, unknown>>;
  err: Array<Record<string, unknown>>;
}

/** Our JSON records on one stream, the SDK's and any other text left out. */
function records(text: string): Array<Record<string, unknown>> {
  const found: Array<Record<string, unknown>> = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue;
    try {
      const record = JSON.parse(line) as Record<string, unknown>;
      if (String(record.module).startsWith('Stream')) found.push(record);
    } catch {
      // not a JSON line
    }
  }
  return found;
}

function run(setup: 'sdk' | 'none'): Run {
  const home = mkdtempSync(join(tmpdir(), 'app-log-streams-'));
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, APP_LOG_SETUP: setup };
    // As deployed: JSON lines, the default level (info), the real fd sinks.
    Object.assign(env, { NODE_ENV: 'production', LOG_LEVEL: '', VITEST: '', SENTRY_DSN: '' });
    const r = spawnSync(process.execPath, ['--import', 'tsx', child], {
      encoding: 'utf8',
      timeout: 60_000,
      env,
    });
    return { status: r.status, out: records(r.stdout), err: records(r.stderr) };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

const msgs = (rs: Array<Record<string, unknown>>): string[] => rs.map((r) => String(r.msg));

describe('app log lines in a process started as the agent starts', () => {
  let r: Run;
  beforeAll(() => {
    r = run('sdk');
  }, 60_000);

  it('info and warn go to stdout (INFO), error to stderr (ERROR)', () => {
    expect(r.status).toBe(0);
    expect(msgs(r.out)).toEqual(expect.arrayContaining(['row info', 'row warn']));
    expect(msgs(r.out)).not.toContain('row error');
    expect(msgs(r.err)).toContain('row error');
    expect(msgs(r.err)).not.toContain('row info');
    expect(msgs(r.err)).not.toContain('row warn');
  });

  it('a logger bound before the setup is routed after it', () => {
    expect(msgs(r.err)).toContain('bound before setup');
    expect(msgs(r.out)).toContain('early after setup');
    expect(msgs(r.err)).not.toContain('early after setup');
  });

  it('only the stream changes: each line keeps its level and fields', () => {
    const line = (rs: Array<Record<string, unknown>>, msg: string) => rs.find((x) => x.msg === msg);
    expect(line(r.out, 'row info')).toMatchObject({ level: 30, module: 'StreamRows', n: 1 });
    expect(line(r.out, 'row warn')).toMatchObject({ level: 40, module: 'StreamRows', n: 2 });
    expect(line(r.err, 'row error')).toMatchObject({ level: 50, module: 'StreamRows', n: 3 });
  });
});

describe('app log lines in a process without that setup (a script, a CLI)', () => {
  it(
    'all stay on stderr, so stdout keeps only the program’s own output',
    { timeout: 60_000 },
    () => {
      const r = run('none');
      expect(r.status).toBe(0);
      expect(r.out).toEqual([]);
      expect(msgs(r.err)).toEqual(
        expect.arrayContaining([
          'bound before setup',
          'row info',
          'row warn',
          'row error',
          'early after setup',
        ])
      );
    }
  );
});
