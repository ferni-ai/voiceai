# Ferni CLI (`apps/cli/`)

> Vendor-neutral guidance for all coding agents. Repo-wide stack, shipping rules, and deploy runbooks live in [AGENTS.md](../../AGENTS.md), [ARCHITECTURE.md](../../ARCHITECTURE.md), and [docs/runbooks/deploy.md](../../docs/runbooks/deploy.md).

## Role & Invocation

Developer, quality-gate, build, and operations CLI for the monorepo. Run from the repo with pnpm:

```bash
pnpm ferni <command>
```

## Directory Map

| Path | Responsibility |
| --- | --- |
| `src/index.ts` | Main CLI entry point and command registration |
| `src/commands/quality/` | CI & hook ratchets: `ratchet.ts`, `architecture-gate.ts`, `decision-gate.ts`, `format-ratchet.ts`, `knip-ratchet.ts`, `mock-paths.ts`, `check-deploy-safety.ts`, `docs-map.ts` |
| `src/commands/build/` | `build.ts`, `build-fast.ts` (esbuild), `build-bundle.ts`, `bundle-agent.ts` |
| `src/commands/deploy/` | `deploy.ts` (async workers only), `rollout.ts` |
| `src/commands/test/` | `test.ts`, `test-all-integrations.ts`, `integration-probes.ts`, `test-voice-e2e.ts` |
| `src/commands/generate/` | Code, persona, API docs, and `SCRIPTS.md` generators |
| `src/commands/ops/` | `health-check.ts`, `cleanup-zombies.ts`, `diagnose-disconnects.ts` |
| `src/commands/setup/`, `src/commands/validate/`, `src/commands/jobs/` | Local setup, secrets sync, validation checks, scheduled job runners |
| `src/commands/agent/`, `src/commands/experiments/`, `src/commands/tools/` | Custom agent wizard, experiment management, tool utilities |

## Non-Inferable Invariants & Gotchas

1. **Deployment boundaries (CRITICAL):**
   - `ferni deploy` deploys **only** async workers (`ferni deploy async`).
   - Web (UI server on Cloud Run `john-bogle-ui`, web app, marketing website) deploys via GitHub workflows on `main` (`deploy-production.yml`, `deploy-firebase.yml`).
   - Voice agent deploys on LiveKit Cloud via `.claude/skills/deploy-agent/SKILL.md` (`lk agent deploy` with rooms=0 gate and absolute `--config`). CLI agent deploy/restart/rollback intentionally refuse; GCE VM deploy is retired.
2. **Nightly integration smoke (`pnpm test:integrations:nightly`):** Runs `commands/test/integration-probes.ts` against `scripts/ops/integration-expected.json` (`working` vs `unavailable`). Exit `0` = all match (`integration-nightly OK`), exit `1` = anomaly, exit `2` = harness error. Change expectations only intentionally with a `why`.
3. **CLI TypeScript ratchet:** `tsc-error-baseline.json` is enforced by `scripts/ci/cli-typecheck-ratchet.mjs`. Never increase CLI type errors.
4. **RootDir constraint (`tsconfig.json`):** `"rootDir": "./src"` — do not import TypeScript source directly from outside `apps/cli/src/`.
5. **CLI safety rules:** Support `--dry-run` on destructive commands, never hardcode secrets (read from Secret Manager; `GCP_PROJECT_ID` defaults to `johnb-2025`, `GCP_REGION` to `us-central1`), and never swallow non-zero exit codes.

## Commands

```bash
pnpm ferni health                        # system health check
pnpm test:cli:unit                       # Vitest unit tests in apps/cli
pnpm test:integrations:nightly           # read-only integration probe check
pnpm quality:arch && pnpm quality:format # architecture and format ratchets
```
