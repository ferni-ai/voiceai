/**
 * Web-server flags are declared in deploy/ui-server/env.yaml, which the deploy
 * passes as --env-vars-file. It replaces the service's env on every deploy, so a flag set by hand on Cloud
 * Run was gone after the next main push (2026-10-17: prod john-bogle-ui had
 * only the 7 vars the workflow sets; MEMORY_VIEW and JOURNAL_ONE_STORE were
 * off). The production workflow is the only deploy path (the ferni CLI's ui
 * deploy was removed 2026-10-17), and the What Ferni Knows panel's build flag
 * must reach both web builds.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { uiServerEnv as workflowEnv, uiServerSecrets as workflowSecrets } from './ui-deploy-env.js';

const ROOT = join(__dirname, '..', '..', '..');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const workflow = read('.github/workflows/deploy-production.yml');
const firebase = read('.github/workflows/deploy-firebase.yml');
const dockerfile = read('docker/Dockerfile.ui');

/**
 * Server flags prod's web server runs with (Seth, 2026-10-17). CALL_HOURS_GUARD
 * and FAMILY_CHECKIN_STOP are on for the agent; the web server places the calls
 * the agent defers and checks family call consent, so it needs them too.
 */
const SERVER_FLAGS = [
  'MEMORY_VIEW=on',
  'JOURNAL_ONE_STORE=on',
  'CALL_HOURS_GUARD=on',
  'FAMILY_CHECKIN_STOP=on',
  // Check-ins: the jobs run, but each sends only to people whose own flag is on (Seth, 2026-10-17).
  'COHORT_FLAGS=on',
  'PROACTIVE_CHANNELS=on',
  'FOLLOW_THROUGH_JOB=on',
  // The hourly pondering job (ponder-job.ts). On the web server it reads only the
  // friends-and-family cohort plus PONDERING_USERS, and only writes their pondering doc.
  'PONDERING=on',
  // The whole team from the first call, introduced by need (Seth, 2026-10-20; the agent has it too).
  'TEAM_BY_NEED=on',
  // The web server places the on-behalf calls the agent defers, so it runs the do-not-call check too.
  'ON_BEHALF_DNC_CHECK=on',
  // Alex's 8am text brief: the job runs, but sends only to people whose own flag is on
  // (feature_flag_overrides; Seth only, 2026-10-19). MORNING_BRIEF_COMMITMENTS stays off.
  'MORNING_BRIEF=on',
  'PROMISES_PANEL=on',
  // The nightly call-sheet job (person-model-job.ts): it builds a sheet only for people whose
  // own PERSON_MODEL flag is on, and reads nothing for anyone else (Seth, 2026-12-29).
  'PERSON_MODEL=on',
  // ferni.ai's AI landing features reach Gemini (Seth, 2026-12-14, all five on).
  'LANDING_AI=on',
  // People in What Ferni Knows lists people only (Seth, 2026-12-24).
  'KNOWN_PEOPLE_ONLY=on',
  // The per-minute scheduled-calls job places "call me at 3" and check-in calls from
  // here, so without these Twilio's stock voice read them (live-agent-call.ts).
  'CALL_USER_LIVE_AGENT=on',
  'CALL_PROACTIVE_LIVE_AGENT=on',
  // A "call me" text is asked "Want me to call you now?" and a YES rings (Seth, 2026-12-28).
  'SMS_CALL_ME=on',
  // A text from a number with no account gets one fixed reply a day (Seth, 2026-12-29).
  'SMS_REPLY_UNVERIFIED=on',
];

/** Proactive check-ins go to the uids in this secret; the repo is public, so never inline. */
const PROACTIVE_USERS_SECRET = 'PROACTIVE_CHANNELS_USERS=proactive-channels-users:latest';

describe('web-server flags survive a deploy', () => {
  it.each(SERVER_FLAGS)('the production workflow sets %s', (flag) => {
    expect(workflowEnv()).toContain(flag);
  });

  it('the Promises build flag reaches both web builds with prod default true', () => {
    expect(firebase).toMatch(
      /VITE_PROMISES_PANEL: \$\{\{ vars\.VITE_PROMISES_PANEL \|\| 'true' \}\}/
    );
    expect(workflow).toMatch(
      /--build-arg VITE_PROMISES_PANEL="\$\{\{ vars\.VITE_PROMISES_PANEL \|\| 'true' \}\}"/
    );
    expect(dockerfile).toMatch(/ARG VITE_PROMISES_PANEL=""\nENV VITE_PROMISES_PANEL=\$VITE_PROMISES_PANEL/);
  });

  it('sends app email through the ferni.ai Workspace, with no provider switch', () => {
    // The step's env holds the repo variables; the script reads them from the shell.
    const workflow = read('.github/workflows/deploy-production.yml');
    const at = workflow.indexOf('id: deploy');
    const stepEnv = workflow.slice(at, workflow.indexOf('run: |', at));
    expect(stepEnv).not.toContain('EMAIL_PROVIDER');
    expect(stepEnv).toContain("EMAIL_FROM: ${{ vars.EMAIL_FROM || 'admin@ferni.ai' }}");
    const env = workflowEnv();
    expect(env.join('\n')).not.toContain('EMAIL_PROVIDER');
    expect(workflowSecrets().join('\n')).not.toMatch(/SENDGRID/);
    expect(env).toContain('EMAIL_FROM=$EMAIL_FROM');
  });

  it('the production workflow mounts the proactive allowlist from Secret Manager', () => {
    expect(workflowSecrets()).toContain(PROACTIVE_USERS_SECRET);
  });

  it('never puts the proactive allowlist in plain env', () => {
    expect(workflowEnv().filter((v) => v.startsWith('PROACTIVE_CHANNELS_USERS='))).toEqual([]);
  });

  it('the What Ferni Knows build flag reaches both web builds with prod default true', () => {
    expect(firebase).toMatch(
      /VITE_MEMORY_VIEW: \$\{\{ vars\.VITE_MEMORY_VIEW \|\| 'true' \}\}/
    );
    expect(workflow).toMatch(
      /--build-arg VITE_MEMORY_VIEW="\$\{\{ vars\.VITE_MEMORY_VIEW \|\| 'true' \}\}"/
    );
    expect(dockerfile).toMatch(/ARG VITE_MEMORY_VIEW=""\nENV VITE_MEMORY_VIEW=\$VITE_MEMORY_VIEW/);
  });

  // The toasts kill switch (apps/web/src/ui/overlay/toast-flag.ts) must reach both
  // builds, or setting VITE_TOAST_REGION=off would change nothing.
  it('the toast-region kill switch reaches both web builds', () => {
    expect(firebase).toMatch(/VITE_TOAST_REGION: \$\{\{ vars\.VITE_TOAST_REGION \}\}/);
    expect(workflow).toMatch(/--build-arg VITE_TOAST_REGION="\$\{\{ vars\.VITE_TOAST_REGION \}\}"/);
    expect(dockerfile).toMatch(
      /ARG VITE_TOAST_REGION=""\nENV VITE_TOAST_REGION=\$VITE_TOAST_REGION/
    );
  });
});
