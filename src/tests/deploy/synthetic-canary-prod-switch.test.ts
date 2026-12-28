/**
 * The voice canary's prod schedule has its own switch, so the dev canary can run on its
 * own first. SYNTHETIC_VOICE_CANARY=on alone must never probe prod.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..', '..');
const workflow = readFileSync(join(ROOT, '.github/workflows/synthetic-voice-canary.yml'), 'utf8');

/** The "Resolve canary targets" step's shell script, de-indented. */
function planScript(): string {
  const start = workflow.indexOf('- name: Resolve canary targets');
  const runAt = workflow.indexOf('run: |', start);
  const lines = workflow
    .slice(runAt + 'run: |'.length)
    .split('\n')
    .slice(1);
  const body: string[] = [];
  for (const line of lines) {
    if (line.trim() !== '' && !line.startsWith('          ')) break;
    body.push(line.slice(10));
  }
  return body.join('\n');
}

function plan(env: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'canary-plan-'));
  const out = join(dir, 'out');
  writeFileSync(out, '');
  execFileSync('bash', ['-c', planScript()], { env: { ...env, GITHUB_OUTPUT: out } });
  return readFileSync(out, 'utf8');
}

describe('synthetic voice canary prod switch', () => {
  it('skips the prod schedule while SYNTHETIC_VOICE_CANARY_PROD is off', () => {
    const out = plan({
      EVENT_NAME: 'schedule',
      SCHEDULE_CRON: '*/30 * * * *',
      PROD_SCHEDULE: 'off',
    });
    expect(out).toContain('has_targets=false');
    expect(out).not.toContain('"env":"prod"');
  });

  it('probes prod on its schedule once SYNTHETIC_VOICE_CANARY_PROD is on', () => {
    const out = plan({
      EVENT_NAME: 'schedule',
      SCHEDULE_CRON: '*/30 * * * *',
      PROD_SCHEDULE: 'on',
    });
    expect(out).toContain('"env":"prod"');
    expect(out).toContain('has_targets=true');
  });

  it('keeps the dev schedule on the main switch alone', () => {
    const out = plan({
      EVENT_NAME: 'schedule',
      SCHEDULE_CRON: '*/15 * * * *',
      PROD_SCHEDULE: 'off',
    });
    expect(out).toContain('"env":"dev"');
    expect(out).toContain('has_targets=true');
  });

  it('reads the prod switch from its own repo variable', () => {
    expect(workflow).toContain("PROD_SCHEDULE: ${{ vars.SYNTHETIC_VOICE_CANARY_PROD || 'off' }}");
  });
});
