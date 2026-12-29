// Slack was removed (2026-12-29): workflow alerts email the operator through the
// "Ferni ops alert" policy, via scripts/ci/ops-alert.sh writing an opsAlert log entry.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const ROOT = resolve(__dirname, '../../..');
const SCRIPT = join(ROOT, 'scripts/ci/ops-alert.sh');
const dir = mkdtempSync(join(tmpdir(), 'ops-alert-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function fakeGcloud(exitCode: number): { bin: string; argsFile: string } {
  const argsFile = join(dir, `args-${exitCode}.json`);
  const bin = join(dir, `gcloud-${exitCode}`);
  writeFileSync(
    bin,
    `#!/usr/bin/env node\nrequire('fs').writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));\nprocess.exit(${exitCode});\n`
  );
  chmodSync(bin, 0o755);
  return { bin, argsFile };
}

describe('scripts/ci/ops-alert.sh', () => {
  it('writes one ERROR entry with the opsAlert key to the github-ops-alerts log', () => {
    const { bin, argsFile } = fakeGcloud(0);
    execFileSync(
      'bash',
      [SCRIPT, 'cost:critical', 'Spend over threshold', '{"dailyCost":"12.34"}'],
      {
        env: {
          ...process.env,
          GCLOUD: bin,
          GITHUB_REPOSITORY: 'o/r',
          GITHUB_RUN_ID: '7',
          OPS_ALERT_EMAIL_LIVE: 'on',
        },
      }
    );
    const args = JSON.parse(readFileSync(argsFile, 'utf8')) as string[];
    expect(args.slice(0, 2)).toEqual(['logging', 'write']);
    expect(args[2]).toBe('github-ops-alerts');
    expect(args).toContain('--severity=ERROR');
    expect(args).toContain('--payload-type=json');
    expect(JSON.parse(args[3])).toMatchObject({
      opsAlert: 'cost:critical',
      message: 'Spend over threshold',
      dailyCost: '12.34',
      runUrl: 'https://github.com/o/r/actions/runs/7',
    });
  });

  it('writes the entry but fails the run while the email is not confirmed live', () => {
    const { bin, argsFile } = fakeGcloud(0);
    rmSync(argsFile, { force: true });
    const r = spawnSync('bash', [SCRIPT, 'errors:spike', 'x'], {
      env: { ...process.env, GCLOUD: bin, OPS_ALERT_EMAIL_LIVE: '' },
    });
    expect(r.status).toBe(1);
    expect(JSON.parse(readFileSync(argsFile, 'utf8'))[2]).toBe('github-ops-alerts');
  });

  it('fails when the entry is not written', () => {
    const { bin } = fakeGcloud(1);
    const r = spawnSync('bash', [SCRIPT, 'errors:spike', 'x'], {
      env: { ...process.env, GCLOUD: bin },
    });
    expect(r.status).not.toBe(0);
  });

  it('rejects a key the policy label would not read cleanly', () => {
    const { bin } = fakeGcloud(0);
    const r = spawnSync('bash', [SCRIPT, 'Cost Alert', 'x'], {
      env: { ...process.env, GCLOUD: bin },
    });
    expect(r.status).toBe(2);
  });
});

describe('the "Ferni ops alert" policy', () => {
  it('keeps the live exclusion of the dev voice agent, so loading the file stays dev-quiet', () => {
    const policy = JSON.parse(readFileSync(join(ROOT, 'monitoring/ops-alert-policy.json'), 'utf8'));
    expect(policy.conditions[0].conditionMatchedLog.filter).toMatch(
      / AND NOT textPayload:"ca-sitdmheba4fg"$/
    );
  });

  it('matches opsAlert entries in the github-ops-alerts log', () => {
    const policy = JSON.parse(readFileSync(join(ROOT, 'monitoring/ops-alert-policy.json'), 'utf8'));
    const { filter } = policy.conditions[0].conditionMatchedLog;
    expect(filter).toContain(
      'logName="projects/johnb-2025/logs/github-ops-alerts" AND jsonPayload.opsAlert:*'
    );
  });
});

interface Step {
  name?: string;
  run?: string;
  with?: Record<string, string>;
}
interface Workflow {
  jobs: Record<string, { steps: Step[] }>;
}
const wf = (f: string) => readFileSync(join(ROOT, '.github/workflows', f), 'utf8');

describe('alerting workflows email the operator instead of Slack', () => {
  it.each(['cost-alerts.yml', 'error-alerting.yml', 'ferni-liveness.yml', 'slo-burn-monitor.yml'])(
    '%s alerts through ops-alert.sh with scripts/ci checked out',
    (file) => {
      const text = wf(file);
      expect(text).not.toMatch(/SLACK|hooks\.slack\.com/);
      for (const job of Object.values((parse(text) as Workflow).jobs)) {
        const steps = job.steps ?? [];
        if (!steps.some((s) => s.run?.includes('scripts/ci/ops-alert.sh'))) continue;
        const checkout = steps.find((s) =>
          String((s as { uses?: string }).uses).startsWith('actions/checkout')
        );
        expect(checkout).toBeDefined();
        const sparse = checkout?.with?.['sparse-checkout'];
        if (sparse) expect(sparse).toContain('scripts/ci');
        return;
      }
      throw new Error(`${file} never calls scripts/ci/ops-alert.sh`);
    }
  );

  it.each(['cost-alerts.yml', 'error-alerting.yml', 'ferni-liveness.yml', 'slo-burn-monitor.yml'])(
    '%s passes OPS_ALERT_EMAIL_LIVE to its alert step',
    (file) => {
      const steps = Object.values((parse(wf(file)) as Workflow).jobs).flatMap((j) => j.steps ?? []);
      const alert = steps.find((s) => s.run?.includes('scripts/ci/ops-alert.sh')) as
        (Step & { env?: Record<string, string> }) | undefined;
      expect(alert?.env?.OPS_ALERT_EMAIL_LIVE).toBe('${{ vars.OPS_ALERT_EMAIL_LIVE }}');
    }
  );

  it('cost-alerts.yml masks the spend before anything can print it', () => {
    const run =
      (parse(wf('cost-alerts.yml')) as Workflow).jobs['check-costs'].steps.find(
        (s) => s.name === "Get yesterday's costs"
      )?.run ?? '';
    const lines = run.split('\n');
    const mask = lines.findIndex((l) => l.includes('::add-mask::$COST'));
    const firstUse = lines.findIndex(
      (l, i) =>
        i > lines.findIndex((x) => x.includes('COST=$(')) &&
        /\$COST\b/.test(l) &&
        !l.includes('add-mask')
    );
    expect(mask).toBeGreaterThan(-1);
    expect(mask).toBeLessThan(firstUse);
  });

  it('security-scan.yml fails a scheduled run on critical advisories and posts nowhere', () => {
    const text = wf('security-scan.yml');
    expect(text).not.toMatch(/SLACK|hooks\.slack\.com/);
    const { steps } = (parse(text) as Workflow).jobs['dependency-audit'];
    expect(steps.find((s) => s.name?.startsWith('Fail on critical'))?.run).toMatch(/exit 1/);
  });

  it('cost-alerts.yml keeps the spend out of the public run log', () => {
    const runs = (parse(wf('cost-alerts.yml')) as Workflow).jobs['check-costs'].steps
      .map((s) => s.run ?? '')
      .join('\n');
    expect(runs).not.toMatch(/\$\{\{\s*steps\.costs\.outputs\.daily_cost/);
    // Lines that print the amount: not into a step output, and not the "not a number" error.
    const printed = runs
      .split('\n')
      .filter((l) => /\becho\b/.test(l) && /\$\{?COST\b/.test(l))
      .filter(
        (l) =>
          !l.includes('GITHUB_OUTPUT') &&
          !l.includes('Could not read cost') &&
          !l.includes('::add-mask::')
      );
    expect(printed).toEqual([]);
  });
});
