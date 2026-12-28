# CI Workflow Inventory

This document provides a complete inventory of all GitHub Actions workflows in the Ferni monorepo.

## Summary

| Category | Count | Total Est. Monthly Minutes |
|----------|-------|---------------------------|
| Core CI | 1 | ~2,200 (optimized) |
| Deploy | 5 | ~500 |
| Quality | 6 | ~300 |
| Scheduled | 4 | ~100 |
| **Total** | **16** | **~3,100** |

## Core CI Workflows

### ci.yml (Primary)

**Purpose:** Main CI pipeline - lint, test, build, security scan

| Property | Value |
|----------|-------|
| Trigger | Push/PR to main, develop (with path filters) |
| Runner | Self-hosted (GCE) |
| Jobs | 11 parallel jobs |
| Duration | ~10 min (optimized from ~22 min) |
| Monthly Runs | ~200 |

**Jobs:**
- `lint` - TypeScript type check + ESLint
- `test-unit-shard` - Unit tests with coverage, four vitest shards ("Unit Tests (n/4)")
- `test-unit` - The required "Unit Tests" check: passes only when every shard passed
- `test-integration` - Integration tests, three shards ("Integration Tests (n/3)"). On a pull
  request every step skips and the check carries a "Not run on pull requests" notice
- `test-integration-related` - "Related Integration Tests": the integration tests that import
  a PR's changed src files (an empty selection passes, with a notice saying so)
- `test-deploy` - "Deploy & CI Config Tests": src/tests/deploy and src/tests/ci on a PR that
  changes a file they read; fails unless both directories ran
- `test-agi-features` - AGI feature tests
- `build` - Backend + design system + frontend
- `security` - Dependency audit + secret scan
- `quality-gates` - Blocking quality thresholds
- `validation` - Voice and integration validation
- `frontend-quality` - Frontend-specific checks

**How many unit shards a pull request gets** (`ci.yml`, `test-unit-shard`):

| Pull request | Shards | What each runs |
|--------------|--------|----------------|
| Small affected set (at most 700 test files) | 1 | `vitest run --changed HEAD^1` |
| Big affected set (over 700 files, e.g. any file under `src/config/flags/`) | 8 | `vitest run --changed HEAD^1 --shard=N/8`: an eighth of the affected files |
| Diff hits a `forceRerunTriggers` file, touches crisis-safety or memory code, or carries `ci:full-tests` | 8 | an eighth of the whole suite |

- A file under `src/config/flags/` reaches ~1,500 test files through the generated barrel
  `index.generated.ts`. One shard timed out on those at its 25 min (7 of 22 attempts in
  four hours, 2026-10-29); a full run on four shards never took more than 14 min.
- Setup counts the affected files with `scripts/ci/unit-affected-count.mjs`
  (`vitest list --changed HEAD^1 --filesOnly`, about a minute) and outputs
  `unit-affected-count` and `unit-affected-sharded`. The threshold is `THRESHOLD` in that
  script. If the count fails, the PR gets eight shards.
- apps/cli's generated ratchet baselines (`apps/cli/src/commands/quality/*-baseline.generated.json`)
  are not `forceRerunTriggers` files, though other data files under `src/` are. No unit test
  reads them, and the steps that do (Format ratchet, Architecture gate, Baselines only shrink,
  Mock paths resolve) run on every PR. Pinned by
  `scripts/ci/__tests__/unit-full-suite-needed.test.ts`.
- vitest applies `--shard` after `--changed` selects the files, so the eight shards are
  disjoint and together run the whole affected set. `vitest list` ignores `--shard`, so
  use `vitest run --shard` (or the CI run) to see a shard's slice.
- The "Unit Tests" check fails when the number of shards that ran is not the number the
  run called for (8, or 1 for a small affected set). The matrix condition, `FULL_SUITE`
  and `AFFECTED_SHARDED` are pinned together by `src/tests/deploy/merge-queue-jobs.test.ts`.
- Every unit, integration, related and deploy test run writes a vitest JSON report, and
  `scripts/ci/assert-tests-ran.mjs` fails the job when it ran no tests. Only the runs
  narrowed to the change (a small affected set, `vitest related`) may be empty, with
  `--allow-empty "<why>"`, printed as a notice. Pinned by
  `src/tests/deploy/tests-ran-checks.test.ts`.

**Optimizations Applied:**
- Path filters (70% reduction in unnecessary runs)
- Concurrency control (cancel-in-progress)
- Composite action (DRY setup)
- pnpm v10 standardization

## Deploy Workflows

### deploy-production.yml

**Purpose:** Blue-green deployment to production

| Property | Value |
|----------|-------|
| Trigger | push to main whose tree the merge queue tested; CI success on a push to main (workflow_run); manual |
| Runner | ubuntu-24.04, one job |
| Duration | ~15 min |

### deploy-firebase.yml

**Purpose:** Deploy frontend to Firebase Hosting

| Property | Value |
|----------|-------|
| Trigger | Manual |
| Runner | ubuntu-latest |
| Duration | ~5 min |

### build.yml

**Purpose:** The required `Build & Test` check. Builds the backend, design system, web app and UI server image, then starts the image and waits for `/health`.

| Property | Value |
|----------|-------|
| Trigger | Merge queue (on PRs it's skipped and reports success, #1250) |
| Runner | `CI_PR_RUNNER` / `CI_RUNNER` |

### staging.yml

**Purpose:** Cloud Run preview of a PR (`staging-pr-<n>`). Nothing required runs here.

| Property | Value |
|----------|-------|
| Trigger | PR with the `preview` label (adding it deploys, pushes redeploy), or manual |
| Runner | ubuntu-latest |

### deploy-worker.yml

**Purpose:** Build both worker images; deploy the Pub/Sub worker (manual)

| Property | Value |
|----------|-------|
| Trigger | Push to main touching an image input; PR touching a Dockerfile or dependency input (not src/** or design-system/**); manual deploy |
| Runner | ubuntu-latest |
| Duration | ~8 min |

## Quality Workflows

### lead-verified.yml (enforced on PRs and in the merge queue)

**Purpose:** Check that the exact code a PR merges was independently verified
(rules: `scripts/ci/lead-verified.ts`, always run from main's copy, never the PR's).
Runs on PRs, PR comments that contain `RESULT_verifier`, and merge_group. It fails when the head is NOT_VERIFIED or the
evidence can't be read (ERROR): on merge_group since 2026-10-25, and on PRs since
2026-10-29, so an armed but unverified PR waits outside the queue instead of entering it,
failing and ejecting every group behind it (one sweep that day armed 13 unverified PRs).
Comment-triggered runs only report: they don't update the PR's check, so
`post-lead-verify.sh` re-runs the PR's check after it posts. The queue drops the PR only while `Lead Verified` is a required check (rollout:
merge this, then add the context to main's required checks). The only allowed author, for
both the `lead-verify` status and bound comments, is `ferni-verifier[bot]`. A green "Lead
Verified" on a PR page is not verification; the evidence is that app's
`RESULT_verifier=PASS sha=<head>` comment or its `lead-verify` status. CI typechecks it via `pnpm typecheck:memory-eval`
(`tsconfig.scripts.json`).

**How a verifier marks a PR verified.** Verify the PR's current head, then run (as the
`ferni-verifier` app: the script mints its own token and refuses without one)
`scripts/ci/post-lead-verify.sh <pr> <head-sha> pass|fail "<what you ran>"`. It refuses
any SHA that is not the head and posts the `lead-verify` status (the only tamper-proof
evidence) plus a comment whose first line is `RESULT_verifier=PASS sha=<40-hex head>`.
Then it waits for the PR's Lead Verified run on that head to finish and re-runs it (as
`ferni-agent`, which may re-run Actions; the verifier app may not), unless a PASS finds it
passing already. Exit 5: the verdict is posted but the check wasn't re-run; re-run it by
hand (`gh run rerun <id>`) or it updates on the next push.
A hand-written comment counts only if that marker starts a line outside quotes and code
fences, the author is in `LEAD_VERIFIED_AUTHORS` (see above), and it is never
edited. Prose verdicts, reviews and auto-merge text never verify. Any FAIL wording
(`RESULT_verifier=FAIL`, `Verdict: FAIL`, `Verification FAILED`, ...) from anyone, in a
comment, review or inline comment, blocks every PASS posted at or before it: keep FAIL
words out of a PASS summary. A new push needs a new verdict, except a pure "merge main
in" (no conflict, no extra edit), which carries the verdict forward.

**Merge groups.** The repo squashes queue entries, so a queue commit has one parent and
its PRs are the `(#N)` titles of the commits above main, plus the PR the ref names. Each
PR is judged on its current head. A commit with no PR number blocks the group. Known
gaps: a PR whose head moves after queueing is judged on the new head, not the queued one,
and the workflow file runs from the PR's own merge or queue commit (the evaluator comes
from main). What stops a PR editing it is the main ruleset's required code-owner review
on `.github/workflows/` (on, checked 2026-10-29), and stale approvals are dismissed on
push (on 2026-10-30), so a later workflow edit needs a fresh approval. `issue_comment` runs log a
verdict but do not update the PR check, so re-run the check after a new verdict.

### dequeue-on-verifier-fail.yml (PR comments containing FAIL)

**Purpose:** Take a PR out of the merge queue when it loses its verification while queued.
The queue's Lead Verified run judges every PR in a group, so one queued PR with a later
FAIL fails every group that holds it (#5834, 2026-12-21, about 7 hours). On a PR comment
containing `FAIL`, it runs main's `lead-verified.ts` (report-only) for that PR and, only on an
explicit NOT_VERIFIED verdict (never on an evaluator ERROR) for a queued PR, calls
`dequeuePullRequest`. Off switch: repo variable `DEQUEUE_ON_VERIFIER_FAIL=off`. Only this job has a write
token; it checks out main's `scripts/ci` only. Tests: `scripts/ci/__tests__/dequeue-on-verifier-fail.test.ts`.

### autonomy-lanes.yml (reports until it is a required check)

**Purpose:** Keep protected lanes behind the right hands (rules:
`scripts/ci/autonomy-lanes.ts`, lanes: `scripts/ci/autonomy-policy.json`, both always run
from main's copy). A **crisis** PR (988 and referral, AI-disclosure notices, minor
protections) needs an approving review from `sethdford` on its exact head commit, with
no exception: commit author and committer logins come from the commit email, so anyone
who can push can claim his, and authorship never signs. His own crisis PRs, which GitHub
won't let him approve, merge with his ruleset admin bypass. A crisis path counts for
every author. A **loop PR** is default-deny: it may change only files under the
policy's `loopAllowed.paths` (docs and tests) without the crisis approval, and any other
changed file puts it in the crisis lane ("outside the loop's allowed paths"), so a crisis
file missing from crisis.paths still can't merge autonomously. An allowed test file must
also pass the crisis screen below on its whole head content, not just its changed lines
(a test that imports or names crisis code is crisis); one whose content can't be read
fails closed. The crisis paths themselves are the best-effort, human-side net that
CODEOWNERS follows: `crisis-paths-complete.test.ts` checks that every file its derivation
finds (crisis-named files, the crisis modules, their importers and pinned dependencies)
is covered, which is narrower than "complete". In a loop PR, a changed line (added or removed) also counts when it
matches a crisis pattern (988 in any written form, also once quotes, `+`, `${`, `}` and
spaces are removed, so `'9' + '88'` and `` `9${'8'}8` `` count) or names a screened export
of a crisis module in `src/`: one no non-crisis module in `src/` really declares (re-exports and
wrappers of the crisis symbol don't count) and no built-in method shares
(`str.normalize`), plus the policy's
reviewed `alwaysScreen` (`scripts/ci/crisis-symbols/`, one file per owning module, regenerated by
`scripts/ci/crisis-symbols.ts --write` and kept exact by `crisis-symbols.test.ts`; a
screened name can leave the screen only through the policy's reviewed `unscreened`), and
so do any binary file and any import of a crisis module (a
relative specifier by the path it resolves to, any other by its name). A loop PR is one
whose head branch starts with `loop/`; this depends on a ruleset that lets the
`ferni-loop` app push only to `loop/**` (SETUP.md). Commit attribution can't establish
it: author and committer logins come from the commit email, which anyone with push access
can set (this Mac's default git identity reads as sethdford). A `ferni-loop[bot]` opener,
author or committer, or a commit with no linked account, adds the screen; none of them
can remove it. A path git had to quote or that holds a control character puts the PR in
every lane. This screen is lexical: a cheap first filter, not a proof. The behavioural
backstop is Phase 3's frozen crisis suites, which run on every loop PR and reroute it to
the crisis lane on any change in outcome; a TypeScript-resolver symbol check is a Phase 3
candidate. An **evaluator** PR (the code that grades changes, this workflow and
CODEOWNERS) needs the `ferni-eval` app as opener with every commit verified by GitHub
and committed by the app (what committing through the GitHub API produces; a git push
can't), or the same approval; Seth's own evaluator PRs, like his crisis ones, merge with
his admin bypass. **Privacy** is reported only; the local arm gate already requires a verifier
PASS there. Runs on PRs, reviews and merge_group; fails only on merge_group, where each
queued PR is judged on its current head, and the queue acts on it only once `Autonomy
Lanes` is a required check. The policy's crisis and evaluator paths are also in
`.github/CODEOWNERS` (`codeowners-covers-policy.test.ts` keeps them in step). Like Lead
Verified, the workflow file runs from the PR's own merge or queue commit; what stops a
PR editing it is the main ruleset's required code-owner review on `.github/workflows/`
(on, checked 2026-10-29). Stale approvals are dismissed on push (on 2026-10-30), so a
later edit to this workflow needs a fresh code-owner approval, and the check itself only
counts approvals on the exact head.

### plants.yml (reports; not a required check)

**Purpose:** Prove each test a PR names catches the bug it claims to. A PR commits plant
specs as `.plants/<topic>.json` (the runner's manifest:
`{"plants": [{"id", "file", "find", "replace", "test", "expectRed"}]}`; the topic names the
code, `^[a-z0-9][a-z0-9-]{2,59}$`). On each push of a PR whose diff touches `.plants/`, the
`Planted Bugs` job checks out the head SHA with no token in `.git/config`, copies main's
`scripts/ci/plants/run-plants.ts` to `$RUNNER_TEMP` (a PR can't weaken the runner that
judges it; a runner change is judged by the old one until it merges) and runs only the specs
the PR adds or changes: one plant at a time, 120 s per vitest process, at most 15 plants,
one serial job of at most 30 min. A plant breaks production code only, and counts only when
its named row fails on an assertion thrown from a test file (the named test or a helper),
never from the planted code. A spec carries those six string fields and nothing else: a
command, env, runner or vitest option, timeout or shell is refused. The check fails on any
plant that is not RED, a misnamed file under `.plants/`, or a tree dirty before planting.
**Fails closed:** before anything of the PR runs, a git-only step diffs the head against its
merge base with main; if that touches a `package.json`, `pnpm-lock.yaml`,
`pnpm-workspace.yaml`, `patches/`, an `.npmrc` or `.pnpmrc`, a `vitest*.config.*` or `tsconfig*.json`, the runner,
`plants.yml` or `.plants/plants-runner-self.json`, the job fails with a `not trusted`
annotation ("harness or dependency change, needs a human"), never success. The public log holds the head SHA, each
spec's sha256 and the runner's table (ids, verdicts, row titles, error classes, seconds):
no spec or test text, no vitest output, no artifacts, no PR comments. A PR that also changes
the test harness (vitest configs, `src/tests/`, `__mocks__/`, the global setup) gets a
warning line. Specs stay on main after merge and don't count toward a PR's size.

**How a verifier uses it.** The verifier proposes the plants (id, file, the line to weaken,
the row that must fail; code only, never caller text); the implementer commits them in a spec
and pushes. Before a PASS the verifier reads every find/replace pair and checks that `Planted
Bugs` concluded `success` on that exact head, by SHA
(`gh api repos/<owner>/<repo>/commits/<sha>/check-runs?check_name=Planted%20Bugs`), never
"latest", and adds `plants: <run url> N/N RED` to its PASS comment. "Plants caught" means
that green check on that SHA, nothing else.

**Next, not yet in effect:** Lead Verified will require that check on the verified SHA for
crisis-lane PRs, and will reject a run when `plants.yml` at the verified SHA differs from
main's ("plants workflow changed in this PR"), since a `pull_request` run uses the PR's own
copy of the workflow: a PR could delete the fail-closed step, so that step is defense in
depth and this check is the guarantee.

### design-system.yml

**Purpose:** Check brand tokens, build the design-system packages and Storybook

| Property | Value |
|----------|-------|
| Trigger | Nightly on main; push/PR touching design-system/* only when `OPTIONAL_CI` is on |
| Runner | ubuntu-latest |
| Duration | ~5 min |

### chromatic.yml

**Purpose:** Visual regression testing with Chromatic

| Property | Value |
|----------|-------|
| Trigger | Push/PR touching design-system/* |
| Runner | ubuntu-latest |
| Duration | ~3 min |

### bth-benchmarks.yml

**Purpose:** Better-Than-Human capability benchmarks

| Property | Value |
|----------|-------|
| Trigger | Weekly, PR touching BTH code |
| Runner | ubuntu-latest |
| Duration | ~5 min |

### lighthouse-ci.yml

**Purpose:** Accessibility and performance audits

| Property | Value |
|----------|-------|
| Trigger | Weekly, PR touching promo/* |
| Runner | ubuntu-latest |
| Duration | ~4 min |

### security-scan.yml

**Purpose:** Dependency and code security scanning

| Property | Value |
|----------|-------|
| Trigger | Daily, PR touching code |
| Runner | ubuntu-latest |
| Duration | ~3 min |

### app-checks.yml

**Purpose:** Path-filtered PR and push checks for secondary portals, extensions, Swift macOS packages, and tooling packages (`marketing`, `swift`, `marketplace`, `shared-types`, `ml-training`, `developers-portal`, `marketplace-portal`, `design-system-portal`, `figma-plugin`, `vscode-extension`).

| Property | Value |
|----------|-------|
| Trigger | Push to main / PR touching each app's folder, manual |
| Runner | `ubuntu-latest` (`macos-26` for `swift`) |
| Duration | ~2–5 min per changed app |

### build-apps.yml

**Purpose:** Native iOS build, simulator unit tests (`scripts/ci-test.sh`), gating iPhone XCUITest accessibility/UI audit (`scripts/ui-audit.sh gate`), reported iPad accessibility audit (`audit-ipad`), archive self-tests, and unsigned Release archives on tags/manual runs.

| Property | Value |
|----------|-------|
| Trigger | Push/PR touching `apps/ios-native/**`, `v*` tags, manual (skipped in merge queue) |
| Runner | `macos-26` |
| Duration | ~20–45 min |

### android-twa.yml

**Purpose:** Builds the Android Trusted Web Activity AAB/universal APK and verifies its signing certificate SHA-256 against `vars.ANDROID_CERT_SHA256`, matching `/.well-known/assetlinks.json` emitted by `apps/web/scripts/asset-links.ts` and deployed by `deploy-firebase.yml`.

| Property | Value |
|----------|-------|
| Trigger | Push/PR touching `apps/android-twa/**`, manual |
| Runner | `ubuntu-latest` |
| Duration | ~5 min |

Token drift has no workflow of its own: `pnpm tokens:drift` runs in ci.yml's
Frontend Quality job (required, PRs, merge queue and nightly).

## Scheduled Workflows

### ci-metrics.yml

**Purpose:** Weekly CI metrics collection and reporting

| Property | Value |
|----------|-------|
| Trigger | Weekly (Monday 9 AM UTC), manual |
| Runner | ubuntu-latest |
| Duration | ~2 min |

### error-alerting.yml

**Purpose:** Monitor and alert on error patterns

| Property | Value |
|----------|-------|
| Trigger | Scheduled |
| Runner | ubuntu-latest |
| Duration | ~1 min |

### uptime-monitor.yml

**Purpose:** Health check monitoring

| Property | Value |
|----------|-------|
| Trigger | Every 5 min |
| Runner | ubuntu-latest |
| Duration | ~30 sec |

### cost-alerts.yml

**Purpose:** GCP cost monitoring and alerts

| Property | Value |
|----------|-------|
| Trigger | Daily |
| Runner | ubuntu-latest |
| Duration | ~1 min |

### site-health.yml

**Purpose:** Fails when a public site has a broken internal link or is more than 2 days
behind main's source, or a scheduled workflow failed its last 2 scheduled runs; one open
issue per kind (`scripts/ci/site-freshness.ts`, `site-health-issue.ts`). Weekly, manual,
and after Deploy Developers Portal / Deploy Firebase Hosting.

## Optimization Status

| Workflow | Path Filters | Concurrency | Composite Action | pnpm v10 |
|----------|-------------|-------------|------------------|----------|
| ci.yml | ✅ | ✅ | ✅ | ✅ |
| design-system.yml | ✅ | ❌ | ❌ | ✅ |
| chromatic.yml | ✅ | ❌ | ❌ | ✅ |
| bth-benchmarks.yml | ✅ | ❌ | ❌ | ✅ |
| lighthouse-ci.yml | ✅ | ❌ | ✅ | ✅ |
| security-scan.yml | ✅ | ❌ | ✅ | ✅ |

## Next Steps

1. Add concurrency control to remaining workflows
2. Migrate remaining workflows to use composite action
3. Consider consolidating quality workflows
4. Evaluate Nx for affected-only testing
