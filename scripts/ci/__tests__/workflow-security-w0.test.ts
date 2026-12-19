/**
 * Wave 0 / PR 0.1 workflow security regression tests:
 *  - staging.yml isolates GCP credentials strictly after pnpm install, design-system build,
 *    and docker build, and declares least-privilege permissions + explicit timeout-minutes.
 *  - rollback.yml eliminates raw `${{ inputs.* }}` interpolation inside `run:` scripts,
 *    uses jq -n --arg for JSON payloads, and declares concurrency + timeout-minutes.
 *  - staging-cleanup.yml declares minimal permissions + timeout-minutes and idempotently
 *    deletes the PR's `staging-*` GitHub Environment.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface WorkflowStep {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  env?: Record<string, unknown>;
  with?: Record<string, unknown>;
}

interface WorkflowJob {
  name?: string;
  'timeout-minutes'?: number;
  permissions?: Record<string, unknown>;
  concurrency?: { group?: string; 'cancel-in-progress'?: unknown } | string;
  steps?: WorkflowStep[];
}

interface WorkflowDoc {
  name?: string;
  permissions?: Record<string, unknown>;
  concurrency?: { group?: string; 'cancel-in-progress'?: unknown } | string;
  jobs?: Record<string, WorkflowJob>;
}

const WORKFLOWS_DIR = join(__dirname, '../../../.github/workflows');

function loadWorkflow(file: string): { raw: string; doc: WorkflowDoc } {
  const raw = readFileSync(join(WORKFLOWS_DIR, file), 'utf8');
  const doc = parse(raw) as WorkflowDoc;
  return { raw, doc };
}

/** Returns steps whose `run` block contains a raw `${{ inputs.* }}` expression. */
export function findRawInputInterpolationsInRun(doc: WorkflowDoc): string[] {
  const hits: string[] = [];
  for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
    for (const [idx, step] of (job.steps ?? []).entries()) {
      if (typeof step.run === 'string' && /\$\{\{\s*inputs\./.test(step.run)) {
        hits.push(`${jobId}#${idx} (${step.name ?? 'unnamed'})`);
      }
    }
  }
  return hits;
}

/** Validates that GCP auth in a job occurs strictly after install/design-system/docker build. */
export function findStagingCredIsolationViolations(job: WorkflowJob): string[] {
  const steps = job.steps ?? [];
  const violations: string[] = [];

  const installIdx = steps.findIndex(
    (s) => typeof s.run === 'string' && /pnpm install\b/.test(s.run)
  );
  const designSystemIdx = steps.findIndex(
    (s) => typeof s.run === 'string' && /design-system\/build\.js/.test(s.run)
  );
  const dockerBuildIdx = steps.findIndex(
    (s) => typeof s.run === 'string' && /\bdocker build\b/.test(s.run)
  );
  const authIdx = steps.findIndex(
    (s) => typeof s.uses === 'string' && s.uses.startsWith('google-github-actions/auth@')
  );
  const gcloudIdx = steps.findIndex(
    (s) => typeof s.uses === 'string' && s.uses.startsWith('google-github-actions/setup-gcloud@')
  );
  const dockerLoginIdx = steps.findIndex(
    (s) => typeof s.run === 'string' && /gcloud auth configure-docker\b/.test(s.run)
  );
  const dockerPushIdx = steps.findIndex(
    (s) => typeof s.run === 'string' && /\bdocker push\b/.test(s.run)
  );

  if (installIdx === -1) violations.push('missing pnpm install step');
  if (designSystemIdx === -1) violations.push('missing design-system/build.js step');
  if (dockerBuildIdx === -1) violations.push('missing docker build step');
  if (authIdx === -1) violations.push('missing google-github-actions/auth step');

  if (authIdx !== -1 && installIdx !== -1 && authIdx <= installIdx) {
    violations.push('google-github-actions/auth runs before pnpm install');
  }
  if (authIdx !== -1 && designSystemIdx !== -1 && authIdx <= designSystemIdx) {
    violations.push('google-github-actions/auth runs before design-system/build.js');
  }
  if (authIdx !== -1 && dockerBuildIdx !== -1 && authIdx <= dockerBuildIdx) {
    violations.push('google-github-actions/auth runs before docker build');
  }
  if (gcloudIdx !== -1 && dockerBuildIdx !== -1 && gcloudIdx <= dockerBuildIdx) {
    violations.push('google-github-actions/setup-gcloud runs before docker build');
  }
  if (dockerLoginIdx !== -1 && dockerBuildIdx !== -1 && dockerLoginIdx <= dockerBuildIdx) {
    violations.push('gcloud auth configure-docker runs before docker build');
  }
  if (authIdx !== -1 && dockerPushIdx !== -1 && authIdx >= dockerPushIdx) {
    violations.push('google-github-actions/auth must run before docker push');
  }

  const buildPhaseEnd = authIdx === -1 ? steps.length : authIdx;
  for (let i = 0; i < buildPhaseEnd; i++) {
    const serialized = JSON.stringify(steps[i]);
    if (serialized.includes('GCP_SA_KEY')) {
      violations.push(`step #${i} (${steps[i]?.name ?? 'unnamed'}) exposes GCP_SA_KEY before auth`);
    }
  }

  return violations;
}

describe('Wave 0 workflow security hardening', () => {
  describe('staging.yml', () => {
    const { doc } = loadWorkflow('staging.yml');

    it('isolates google-github-actions/auth strictly after pnpm install, design-system build, and docker build', () => {
      const deployJob = doc.jobs?.['deploy-staging'];
      expect(deployJob).toBeDefined();
      if (!deployJob) throw new Error('deploy-staging job missing');
      expect(findStagingCredIsolationViolations(deployJob)).toEqual([]);

      const installStep = deployJob.steps?.find(
        (s) => typeof s.run === 'string' && /pnpm install\b/.test(s.run)
      );
      expect(installStep?.run).toContain('--frozen-lockfile');
      expect(installStep?.run).not.toContain('--no-frozen-lockfile');
    });

    it('declares least-privilege permissions, concurrency, and explicit timeout-minutes on every job', () => {
      expect(doc.permissions).toEqual({ contents: 'read' });
      expect(doc.concurrency).toBeDefined();
      for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
        expect(job['timeout-minutes'], `${jobId} missing timeout-minutes`).toBeGreaterThan(0);
        expect(job.permissions, `${jobId} missing explicit permissions`).toBeDefined();
      }
    });

    it('detects credential-before-build regressions in synthetic fixtures', () => {
      const badJob: WorkflowJob = {
        steps: [
          {
            name: 'Auth',
            uses: 'google-github-actions/auth@v3',
            with: { credentials_json: '${{ secrets.GCP_SA_KEY }}' },
          },
          { name: 'Install', run: 'pnpm install --frozen-lockfile\nnode design-system/build.js' },
          { name: 'Build', run: 'docker build .' },
          { name: 'Push', run: 'docker push gcr.io/p/img:tag' },
        ],
      };
      const violations = findStagingCredIsolationViolations(badJob);
      expect(violations).toContain('google-github-actions/auth runs before pnpm install');
      expect(violations).toContain('google-github-actions/auth runs before docker build');
    });
  });

  describe('rollback.yml', () => {
    const { doc } = loadWorkflow('rollback.yml');

    it('has zero raw ${{ inputs.* }} interpolations in any run: block', () => {
      expect(findRawInputInterpolationsInRun(doc)).toEqual([]);

      // Also ensure no untrusted github.actor / needs.* direct shell interpolation remains.
      for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
        for (const step of job.steps ?? []) {
          if (typeof step.run === 'string') {
            expect(step.run, `${jobId}/${step.name} still interpolates \${{ in run:`).not.toMatch(
              /\$\{\{/
            );
          }
        }
      }
    });

    it('builds DORA JSON payloads safely with jq -n --arg from step env:', () => {
      const trackJob = doc.jobs?.['track-rollback'];
      expect(trackJob).toBeDefined();
      const steps = trackJob?.steps ?? [];
      expect(steps.length).toBeGreaterThanOrEqual(2);
      for (const step of steps) {
        expect(step.run).toContain('jq -n');
        expect(step.run).toContain('--arg');
        expect(step.env?.ROLLBACK_REASON).toBe('${{ inputs.reason }}');
        expect(step.env?.ROLLBACK_SERVICE).toBe('${{ inputs.service }}');
      }
    });

    it('declares top-level concurrency, permissions, and explicit timeout-minutes on every job', () => {
      expect(doc.concurrency).toBeDefined();
      expect(doc.permissions).toBeDefined();

      // Top-level concurrency group must not collide with rollback-ui-server's prod-rollback group.
      const topGroup =
        typeof doc.concurrency === 'string' ? doc.concurrency : doc.concurrency?.group;
      const uiConc = doc.jobs?.['rollback-ui-server']?.concurrency;
      const uiGroup = typeof uiConc === 'string' ? uiConc : uiConc?.group;
      expect(topGroup).toBeTruthy();
      expect(uiGroup).toBe('prod-rollback');
      expect(topGroup).not.toBe(uiGroup);

      for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
        expect(job['timeout-minutes'], `${jobId} missing timeout-minutes`).toBeGreaterThan(0);
      }
    });

    it('detects raw ${{ inputs.* }} injection regressions in synthetic fixtures', () => {
      const vulnerable: WorkflowDoc = {
        jobs: {
          track: {
            steps: [{ name: 'Bad', run: 'curl -d \'{"reason": "${{ inputs.reason }}"}\'' }],
          },
        },
      };
      expect(findRawInputInterpolationsInRun(vulnerable)).toEqual(['track#0 (Bad)']);
    });
  });

  describe('staging-cleanup.yml', () => {
    const { doc } = loadWorkflow('staging-cleanup.yml');

    it('declares explicit minimal permissions and timeout-minutes', () => {
      expect(doc.permissions).toEqual({ contents: 'read', deployments: 'write' });
      const cleanupJob = doc.jobs?.cleanup;
      expect(cleanupJob).toBeDefined();
      expect(cleanupJob?.['timeout-minutes']).toBeGreaterThan(0);
      expect(cleanupJob?.permissions).toEqual({
        contents: 'read',
        deployments: 'write',
        'id-token': 'write',
      });
    });

    it('deletes the PR staging-* GitHub Environment idempotently (handling 404) without shell injection', () => {
      const steps = doc.jobs?.cleanup?.steps ?? [];
      const envStep = steps.find(
        (s) =>
          typeof s.run === 'string' &&
          /DELETE/.test(s.run) &&
          /\/repos\/\$REPO\/environments\//.test(s.run)
      );
      expect(envStep).toBeDefined();
      expect(envStep?.env?.HEAD_REF).toBe('${{ github.head_ref }}');
      expect(envStep?.env?.REPO).toBe('${{ github.repository }}');
      expect(envStep?.run).toContain('ENV_NAME="staging-$SAFE_BRANCH"');
      expect(envStep?.run).toContain('404)');
      expect(envStep?.run).not.toMatch(/\$\{\{/);
    });
  });
});
