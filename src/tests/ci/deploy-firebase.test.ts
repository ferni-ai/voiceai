/**
 * Hardening and safety contract for .github/workflows/deploy-firebase.yml
 * (Wave 0 / PR 0.2):
 * - Working rollback via firebase hosting:channel:list + firebase hosting:clone
 *   using GOOGLE_APPLICATION_CREDENTIALS (zero broken hosting:rollback, zero
 *   deprecated FIREBASE_TOKEN).
 * - Gating via deploy-freeze.sh gate, deploy-forward-guard.sh, and merge-queue
 *   / CI pass verdicts (matching deploy-production.yml).
 * - Path-based change detection for Deploy App vs Deploy Landing, with
 *   workflow_dispatch target override.
 * - 3x exponential retry on Firebase Hosting uploads, Playwright Chromium cache,
 *   least-privilege permissions, timeout-minutes, concurrency, and zero unsafe
 *   ${{ inputs.* }} shell interpolation.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const ROOT = join(__dirname, '..', '..', '..');
const WORKFLOW_PATH = join(ROOT, '.github/workflows/deploy-firebase.yml');
const workflowText = readFileSync(WORKFLOW_PATH, 'utf8');

interface WorkflowStep {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  'working-directory'?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
  run?: string;
}

interface WorkflowJob {
  name?: string;
  'runs-on'?: string;
  needs?: string | string[];
  if?: string;
  'timeout-minutes'?: number;
  permissions?: Record<string, string>;
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean };
  outputs?: Record<string, string>;
  steps?: WorkflowStep[];
}

interface WorkflowDoc {
  name?: string;
  on?: Record<string, unknown>;
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean };
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  jobs?: Record<string, WorkflowJob>;
}

const doc = parse(workflowText) as WorkflowDoc;
const jobs = doc.jobs ?? {};

function stepOf(jobId: string, stepName: string): WorkflowStep {
  const step = (jobs[jobId]?.steps ?? []).find((s) => s.name === stepName);
  if (!step) throw new Error(`Step "${stepName}" not found in job "${jobId}"`);
  return step;
}

function stepIndex(jobId: string, stepName: string): number {
  return (jobs[jobId]?.steps ?? []).findIndex((s) => s.name === stepName);
}

const RUNNER_BASH = ['--noprofile', '--norc', '-e', '-o', 'pipefail'];
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('deploy-firebase.yml: rollback and credential safety', () => {
  it('never uses the non-existent firebase hosting:rollback command or deprecated FIREBASE_TOKEN', () => {
    expect(workflowText).not.toContain('hosting:rollback');
    expect(workflowText).not.toContain('FIREBASE_TOKEN');
  });

  it('records live versions via firebase hosting:channel:list with GOOGLE_APPLICATION_CREDENTIALS before deploying', () => {
    const appRecordIdx = stepIndex('deploy-app', 'Record live versions (ferni-prod and johnb-app)');
    const appDeployFerniIdx = stepIndex('deploy-app', 'Deploy to Firebase (ferni-prod)');
    const appDeployJohnbIdx = stepIndex(
      'deploy-app',
      'Deploy to Firebase (johnb-app / app.ferni.ai)'
    );
    expect(appRecordIdx).toBeGreaterThan(-1);
    expect(appRecordIdx).toBeLessThan(appDeployFerniIdx);
    expect(appRecordIdx).toBeLessThan(appDeployJohnbIdx);

    const appRecord = stepOf('deploy-app', 'Record live versions (ferni-prod and johnb-app)');
    expect(appRecord.run).toContain('GOOGLE_APPLICATION_CREDENTIALS');
    expect(appRecord.run).toContain('firebase hosting:channel:list');
    expect(appRecord.run).toContain('ferni-prod');
    expect(appRecord.run).toContain('johnb-app');

    const landingRecordIdx = stepIndex('deploy-landing', 'Record live version (ferni-landing)');
    const landingDeployIdx = stepIndex('deploy-landing', 'Deploy landing to Firebase');
    expect(landingRecordIdx).toBeGreaterThan(-1);
    expect(landingRecordIdx).toBeLessThan(landingDeployIdx);

    const landingRecord = stepOf('deploy-landing', 'Record live version (ferni-landing)');
    expect(landingRecord.run).toContain('GOOGLE_APPLICATION_CREDENTIALS');
    expect(landingRecord.run).toContain('firebase hosting:channel:list --site ferni-landing');
  });

  it('rolls back via firebase hosting:clone and guards cleanly when version lookup is empty', () => {
    const appRollback = stepOf('deploy-app', 'Rollback on health check failure');
    const landingRollback = stepOf('deploy-landing', 'Rollback on health check failure');

    expect(appRollback.run).toContain('firebase hosting:clone');
    expect(landingRollback.run).toContain('firebase hosting:clone');

    // Execute the real app rollback script with a fake firebase CLI.
    const dir = makeTempDir('fb-rollback-app-');
    const bin = join(dir, 'bin');
    const log = join(dir, 'firebase.log');
    const summary = join(dir, 'summary.md');
    spawnSync('mkdir', ['-p', bin]);
    writeFileSync(join(bin, 'firebase'), `#!/usr/bin/env bash\necho "$*" >> "${log}"\n`);
    chmodSync(join(bin, 'firebase'), 0o755);

    // Case 1: valid versions for both sites
    writeFileSync(log, '');
    writeFileSync(summary, '');
    const withVersions = spawnSync('bash', [...RUNNER_BASH, '-c', appRollback.run ?? ''], {
      env: {
        PATH: `${bin}:/usr/bin:/bin`,
        GITHUB_STEP_SUMMARY: summary,
        FERNI_PROD_SITE: 'ferni-prod',
        FERNI_PROD_VERSION: 'ver-111',
        JOHNB_APP_SITE: 'johnb-2025',
        JOHNB_APP_VERSION: 'ver-222',
      },
      encoding: 'utf8',
    });
    expect(withVersions.status).toBe(1);
    expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual([
      'hosting:clone ferni-prod@ver-111 ferni-prod:live',
      'hosting:clone johnb-2025@ver-222 johnb-2025:live',
    ]);

    // Case 2: empty/null version lookup is guarded cleanly without invoking hosting:clone with empty version
    writeFileSync(log, '');
    writeFileSync(summary, '');
    const emptyVersion = spawnSync('bash', [...RUNNER_BASH, '-c', appRollback.run ?? ''], {
      env: {
        PATH: `${bin}:/usr/bin:/bin`,
        GITHUB_STEP_SUMMARY: summary,
        FERNI_PROD_SITE: 'ferni-prod',
        FERNI_PROD_VERSION: '',
        JOHNB_APP_SITE: 'johnb-2025',
        JOHNB_APP_VERSION: 'null',
      },
      encoding: 'utf8',
    });
    expect(emptyVersion.status).toBe(1);
    expect(readFileSync(log, 'utf8').trim()).toBe('');
    expect(emptyVersion.stdout).toContain('skipping rollback');

    // Case 3: landing rollback with valid version vs empty version
    writeFileSync(log, '');
    writeFileSync(summary, '');
    const landingValid = spawnSync('bash', [...RUNNER_BASH, '-c', landingRollback.run ?? ''], {
      env: {
        PATH: `${bin}:/usr/bin:/bin`,
        GITHUB_STEP_SUMMARY: summary,
        VERSION: 'ver-333',
      },
      encoding: 'utf8',
    });
    expect(landingValid.status).toBe(1);
    expect(readFileSync(log, 'utf8').trim()).toBe(
      'hosting:clone ferni-landing@ver-333 ferni-landing:live'
    );

    writeFileSync(log, '');
    const landingEmpty = spawnSync('bash', [...RUNNER_BASH, '-c', landingRollback.run ?? ''], {
      env: {
        PATH: `${bin}:/usr/bin:/bin`,
        GITHUB_STEP_SUMMARY: summary,
        VERSION: '',
      },
      encoding: 'utf8',
    });
    expect(landingEmpty.status).toBe(1);
    expect(readFileSync(log, 'utf8').trim()).toBe('');
    expect(landingEmpty.stdout).toContain('skipping rollback');
  });

  it('isolates GCP auth after install and build steps, and gives gate zero cloud credentials', () => {
    const gateSteps = jobs.gate?.steps ?? [];
    expect(gateSteps.some((s) => s.uses?.startsWith('google-github-actions/auth'))).toBe(false);
    expect(JSON.stringify(jobs.gate)).not.toContain('GCP_SA_KEY');
    expect(JSON.stringify(jobs.gate)).not.toContain('FIREBASE_SERVICE_ACCOUNT');

    expect(stepIndex('deploy-app', 'Build frontend')).toBeLessThan(
      stepIndex('deploy-app', 'Authenticate to Google Cloud')
    );
    expect(stepIndex('deploy-landing', 'Check light and dark mode on the built site')).toBeLessThan(
      stepIndex('deploy-landing', 'Authenticate to Google Cloud')
    );
  });
});

describe('deploy-firebase.yml: freeze, forward-guard, and CI gating', () => {
  it('gates push deploys on deploy-freeze.sh gate, queue-tested + queue-fast-path.sh, and workflow_run CI', () => {
    expect(doc.on).toHaveProperty('workflow_run');
    expect(doc.on).toHaveProperty('push');
    expect(doc.on).toHaveProperty('workflow_dispatch');

    const freezeStep = stepOf('gate', 'Check deploy freeze');
    expect(freezeStep.run).toContain('bash scripts/ci/deploy-freeze.sh gate');

    const queueStep = stepOf('gate', 'Did the merge queue already test this tree?');
    expect(queueStep.uses).toBe('./.github/actions/queue-tested');

    const verdictStep = stepOf('gate', 'Does that run count as full CI?');
    expect(verdictStep.run).toContain('bash scripts/ci/queue-fast-path.sh');

    const manualCi = stepOf('gate', 'Require CI to pass on this commit');
    expect(manualCi.if).toContain("github.event_name == 'workflow_dispatch'");
    expect(manualCi.if).toContain('!inputs.skip_tests');
    expect(manualCi.run).toContain('actions/workflows/ci.yml/runs');
  });

  it('runs deploy-forward-guard.sh and re-checks deploy-freeze.sh gate in both deploy jobs', () => {
    for (const jobId of ['deploy-app', 'deploy-landing']) {
      const guard = stepOf(jobId, 'Forward-only guard');
      expect(guard.run).toContain('bash scripts/ci/deploy-forward-guard.sh');
      expect(guard.env?.ALLOW_IDENTICAL).toBe('true');
      expect(guard.env?.QUEUE_TESTED).toBe('${{ needs.gate.outputs.queue_tested }}');
      expect(guard.env?.QUEUE_RUN_ID).toBe('${{ needs.gate.outputs.queue_run_id }}');

      const recheck = stepOf(jobId, 'Re-check deploy freeze');
      expect(recheck.run).toContain('bash scripts/ci/deploy-freeze.sh gate');
      expect(stepIndex(jobId, 'Forward-only guard')).toBeLessThan(
        stepIndex(jobId, 'Re-check deploy freeze')
      );
    }
  });

  it('allows identical SHA in deploy-forward-guard.sh only when ALLOW_IDENTICAL=true while still blocking behind commits', () => {
    const script = readFileSync(join(ROOT, 'scripts/ci/deploy-forward-guard.sh'), 'utf8');
    expect(script).toContain(
      '[ "${ALLOW_IDENTICAL:-false}" = true ] && deploy "matches production\'s $live (ALLOW_IDENTICAL)"'
    );
  });
});

describe('deploy-firebase.yml: path-based change detection and workflow_dispatch override', () => {
  const detectStep = stepOf('gate', 'Detect changed paths');
  const script = detectStep.run ?? '';

  function runDetect(opts: {
    event: 'push' | 'workflow_dispatch' | 'workflow_run';
    target?: string;
    changedFiles?: string[];
    /** head SHAs of green push CI runs on main, newest first (workflow_run only) */
    greenRuns?: string[];
  }): Record<string, string> {
    const dir = makeTempDir('fb-detect-');
    const bin = join(dir, 'bin');
    const out = join(dir, 'github_output');
    spawnSync('mkdir', ['-p', bin]);
    writeFileSync(out, '');

    const payload = JSON.stringify({
      files: (opts.changedFiles ?? []).map((filename) => ({ filename })),
    });
    writeFileSync(join(dir, 'compare.json'), payload);
    const runs = JSON.stringify({
      workflow_runs: (opts.greenRuns ?? []).map((head_sha) => ({ head_sha })),
    });
    writeFileSync(join(dir, 'runs.json'), runs);
    // compare answers only from the expected base, so a wrong base shows as no files
    writeFileSync(
      join(bin, 'gh'),
      [
        '#!/usr/bin/env bash',
        `case "$2" in`,
        `  */actions/workflows/*) cat "${join(dir, 'runs.json')}" ;;`,
        `  */compare/${'c'.repeat(40)}...*|*/compare/${'a'.repeat(40)}...*) cat "${join(dir, 'compare.json')}" ;;`,
        `  *) echo '{"files":[]}' ;;`,
        'esac',
        '',
      ].join('\n')
    );
    chmodSync(join(bin, 'gh'), 0o755);

    const res = spawnSync('bash', [...RUNNER_BASH, '-c', script], {
      env: {
        PATH: `${bin}:/usr/bin:/bin`,
        GITHUB_REPOSITORY: 'ferni-ai/voiceai',
        GITHUB_OUTPUT: out,
        GH_TOKEN: 'test-token',
        EVENT: opts.event,
        TARGET: opts.target ?? '',
        BEFORE_SHA: opts.event === 'push' ? 'a'.repeat(40) : '',
        CI_WORKFLOW_ID: '123',
        SHA: 'b'.repeat(40),
      },
      encoding: 'utf8',
    });
    expect(res.status, res.stdout + res.stderr).toBe(0);

    return Object.fromEntries(
      readFileSync(out, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => line.split('=') as [string, string])
    );
  }

  it.each([
    ['web app change', ['apps/web/src/app.ts'], { app: 'true', landing: 'false' }],
    ['flag change', ['src/config/flags/EXAMPLE_FLAG.ts'], { app: 'true', landing: 'false' }],
    [
      'landing page change',
      ['apps/website/ferni-website/src/index.njk'],
      { app: 'false', landing: 'true' },
    ],
    [
      'design token change triggers both',
      ['design-system/tokens/colors.json'],
      { app: 'true', landing: 'true' },
    ],
    [
      'backend-only change deploys neither',
      ['src/agents/voice-agent-entry.ts', 'docs/README.md'],
      { app: 'false', landing: 'false' },
    ],
  ])('push: %s', (_label, changedFiles, expected) => {
    expect(runDetect({ event: 'push', changedFiles })).toEqual(expected);
  });

  it('fails open to deploy both targets when compare hits the 300-file API cap', () => {
    const many = Array.from({ length: 300 }, (_, i) => `docs/file-${i}.md`);
    expect(runDetect({ event: 'push', changedFiles: many })).toEqual({
      app: 'true',
      landing: 'true',
    });
  });

  it('after push CI passes, diffs from the previous green push CI, not just the tip commit', () => {
    // 12-21: the app change was deferred at push time, then the next green commit
    // touched only backend files, so app.ferni.ai stayed on 12-19's build.
    expect(
      runDetect({
        event: 'workflow_run',
        greenRuns: ['b'.repeat(40), 'c'.repeat(40)],
        changedFiles: ['apps/web/src/ui/your-year-with-ferni.ui.ts', 'src/api/helpers.ts'],
      })
    ).toEqual({ app: 'true', landing: 'false' });
  });

  it('after push CI passes with no earlier green run to compare against, deploys both', () => {
    expect(runDetect({ event: 'workflow_run', greenRuns: ['b'.repeat(40)] })).toEqual({
      app: 'true',
      landing: 'true',
    });
  });

  it.each([
    ['app', { app: 'true', landing: 'false' }],
    ['landing', { app: 'false', landing: 'true' }],
    ['both', { app: 'true', landing: 'true' }],
  ])('workflow_dispatch target=%s overrides path filters', (target, expected) => {
    expect(runDetect({ event: 'workflow_dispatch', target })).toEqual(expected);
  });
});

describe('deploy-firebase.yml: retries, Playwright cache, permissions, timeouts, concurrency, and injection safety', () => {
  it('wraps every Firebase Hosting upload step in a 3x exponential retry loop', () => {
    const uploadSteps: Array<[string, string, string]> = [
      ['deploy-app', 'Deploy to Firebase (ferni-prod)', 'hosting:ferni-prod'],
      ['deploy-app', 'Deploy to Firebase (johnb-app / app.ferni.ai)', 'hosting:johnb-app'],
      ['deploy-landing', 'Deploy landing to Firebase', 'hosting:ferni-landing'],
    ];

    for (const [jobId, stepName, targetArg] of uploadSteps) {
      const step = stepOf(jobId, stepName);
      expect(step.run, `${jobId}/${stepName}`).toContain('for attempt in 1 2 3');
      expect(step.run, `${jobId}/${stepName}`).toContain(`firebase deploy --only ${targetArg}`);
      expect(step.run, `${jobId}/${stepName}`).toContain('delay=$((delay * 2))');
    }
  });

  it('caches Playwright Chromium in both deploy-app and deploy-landing', () => {
    for (const jobId of ['deploy-app', 'deploy-landing']) {
      const cacheStep = stepOf(jobId, 'Cache Playwright chromium');
      expect(cacheStep.uses).toMatch(/^actions\/cache@/);
      expect(cacheStep.with?.path).toBe('~/.cache/ms-playwright');

      const installStep = stepOf(jobId, 'Install Playwright chromium');
      expect(installStep.env?.CACHE_HIT).toContain('steps.playwright-cache.outputs.cache-hit');
      expect(installStep.run).toContain('install-deps chromium');
    }
  });

  it('sets explicit least-privilege read-only permissions, timeout-minutes, and concurrency', () => {
    expect(doc.permissions).toBeDefined();
    expect(Object.values(doc.permissions ?? {}).every((v) => v === 'read')).toBe(true);

    expect(doc.concurrency?.group).toBeTruthy();
    expect(doc.concurrency?.['cancel-in-progress']).toBe(false);

    const wifDeployJobs = new Set(['deploy-app', 'deploy-landing']);
    for (const [jobId, job] of Object.entries(jobs)) {
      expect(job.permissions, `${jobId}: explicit permissions`).toBeDefined();
      expect(
        Object.entries(job.permissions ?? {}).every(
          ([k, v]) =>
            v === 'read' || (wifDeployJobs.has(jobId) && k === 'id-token' && v === 'write')
        ),
        `${jobId}: least-privilege permissions (read-only + id-token: write on WIF deploy jobs)`
      ).toBe(true);
      expect(job['timeout-minutes'], `${jobId}: explicit timeout-minutes`).toBeGreaterThan(0);
    }

    expect(jobs['deploy-app']?.['timeout-minutes']).toBe(20);
    expect(jobs['deploy-landing']?.['timeout-minutes']).toBe(20);
    expect(jobs['deploy-app']?.concurrency?.['cancel-in-progress']).toBe(false);
    expect(jobs['deploy-landing']?.concurrency?.['cancel-in-progress']).toBe(false);
  });

  it('has zero unsafe ${{ inputs.* }} or attacker-controlled commit message interpolation inside run: scripts', () => {
    const unsafePattern =
      /\$\{\{\s*(inputs\.|github\.event\.inputs\.|github\.event\.head_commit\.message)/;
    for (const [jobId, job] of Object.entries(jobs)) {
      for (const step of job.steps ?? []) {
        if (!step.run) continue;
        expect(
          unsafePattern.test(step.run),
          `${jobId}/${step.name ?? '(unnamed)'}: must pass inputs via env:, never interpolate in run:`
        ).toBe(false);
      }
    }
  });
});
