# Ferni Scripts Reference

> **Auto-generated** from `package.json`. Do not edit directly. Run `pnpm tsx scripts/docs/generate-scripts-doc.ts` (or `pnpm generate:scripts-doc`) to update.

This project uses **pnpm** (`packageManager` in `package.json`). All commands below are invoked with `pnpm <script>`.

## Quick Start

```bash
pnpm install                 # install dependencies and configure git hooks
pnpm dev                     # start voice agent worker (src/agent.ts dev)
pnpm ui-server               # start UI/API server on :3002
pnpm -C apps/web dev         # start web app on :3004
pnpm typecheck               # TypeScript check (8 GB heap)
pnpm test:unit               # unit tests
pnpm quality                 # typecheck + lint + format + tests
pnpm ferni                   # interactive CLI
```

---

## Core Development

Primary development, build, and local server commands.

| Script | Command |
| --- | --- |
| `pnpm build` | `tsx src/config/generated-lists.ts && NODE_OPTIONS='--max-old-space-si...` |
| `pnpm dev` | `tsx src/config/generated-lists.ts && tsx scripts/build-tool-manifest....` |
| `pnpm dev:e2e` | `source .env.e2e-all-features 2>/dev/null \|\| true && npx tsx apps/cl...` |
| `pnpm dev:full` | `pnpm ui-server & pnpm dev` |
| `pnpm dev:hybrid` | `SERVICE_MODE=hybrid pnpm dev` |
| `pnpm dev:jack-b` | `PERSONA_ID=jack-b node --max-old-space-size=3072 --import tsx src/age...` |
| `pnpm dev:peter` | `PERSONA_ID=peter-john node --max-old-space-size=3072 --import tsx src...` |
| `pnpm dev:services` | `npx tsx apps/cli/src/commands/setup/dev-services.ts` |
| `pnpm dev:services:docker` | `docker compose -f docker-compose.services.yml up --build` |
| `pnpm dev:services:personas` | `npx tsx apps/cli/src/commands/setup/dev-services.ts personas` |
| `pnpm dev:services:tools` | `npx tsx apps/cli/src/commands/setup/dev-services.ts tools` |
| `pnpm gateway` | `npx tsx src/servers/gateway.ts` |
| `pnpm gen:lists` | `tsx src/config/generated-lists.ts` |
| `pnpm start` | `node --max-old-space-size=3072 dist/agent.js start` |
| `pnpm start:jack-b` | `PERSONA_ID=jack-b node --max-old-space-size=3072 dist/agent.js start` |
| `pnpm start:peter` | `PERSONA_ID=peter-john node --max-old-space-size=3072 dist/agent.js start` |
| `pnpm ui-server` | `PORT=${UI_SERVER_PORT:-3002} npx tsx src/servers/api/index.ts` |

## Testing & Evals

Unit, integration, E2E, validation, and evaluation runners.

| Script | Command |
| --- | --- |
| `pnpm canary` | `pnpm ferni canary` |
| `pnpm canary:status` | `pnpm ferni canary status` |
| `pnpm canary:voice` | `node scripts/voice-canary/run-canary.mjs` |
| `pnpm eval:memory` | `tsx scripts/memory-eval/stages.ts` |
| `pnpm eval:memory:superhuman-gate` | `tsx scripts/memory-eval/superhuman-release-gate.ts --self-check` |
| `pnpm eval:superhuman` | `tsx scripts/superhuman-eval/runner.ts` |
| `pnpm test` | `vitest run` |
| `pnpm test:agents` | `npx tsx src/cli/commands/test-agents.ts` |
| `pnpm test:agents:gate` | `npx tsx src/cli/commands/test-agents.ts --gate` |
| `pnpm test:agents:verbose` | `npx tsx src/cli/commands/test-agents.ts --verbose --report` |
| `pnpm test:agi-actions-api` | `vitest run --config vitest.config.external.ts src/tests/integration/a...` |
| `pnpm test:agi-e2e` | `pnpm playwright test e2e/action-confirmation.spec.ts` |
| `pnpm test:agi-features` | `vitest run src/tests/agi-features/` |
| `pnpm test:agi-features:coverage` | `NODE_OPTIONS='--max-old-space-size=8192' vitest run src/tests/agi-fea...` |
| `pnpm test:all` | `npx tsx apps/cli/src/commands/test/test.ts all` |
| `pnpm test:bth` | `npx tsx src/tests/e2e/better-than-human/runner.ts` |
| `pnpm test:bth:critical` | `npx tsx src/tests/e2e/better-than-human/runner.ts --critical` |
| `pnpm test:bth:verbose` | `npx tsx src/tests/e2e/better-than-human/runner.ts --verbose` |
| `pnpm test:call:twoway` | `npx tsx scripts/test-two-way-call.ts` |
| `pnpm test:cli` | `npx tsx apps/cli/src/commands/test/test.ts` |
| `pnpm test:cli:unit` | `cd apps/cli && vitest run` |
| `pnpm test:coverage` | `NODE_OPTIONS='--max-old-space-size=8192' vitest run --coverage` |
| `pnpm test:diagnose` | `npx tsx src/cli/commands/diagnose-tools.ts` |
| `pnpm test:e2e` | `npx tsx apps/cli/src/commands/test/test-e2e.ts` |
| `pnpm test:e2e:tools` | `npx tsx scripts/test-tool-execution-e2e.ts` |
| `pnpm test:e2e:tools:crisis` | `npx tsx scripts/test-tool-execution-e2e.ts --tool crisis --verbose` |
| `pnpm test:e2e:tools:music` | `npx tsx scripts/test-tool-execution-e2e.ts --tool music --verbose` |
| `pnpm test:e2e:tools:verbose` | `npx tsx scripts/test-tool-execution-e2e.ts --verbose` |
| `pnpm test:e2e:vitest` | `vitest run --config vitest.config.e2e.ts` |
| `pnpm test:external` | `vitest run --config vitest.config.external.ts` |
| `pnpm test:frontend` | `cd apps/web && vitest run` |
| `pnpm test:frontend:watch` | `cd apps/web && vitest` |
| `pnpm test:gemini` | `vitest run src/tests/e2e/gemini-integration/gemini-e2e.test.ts` |
| `pnpm test:gemini:critical` | `CRITICAL_ONLY=true vitest run src/tests/e2e/gemini-integration/gemini...` |
| `pnpm test:gemini:memory` | `npx tsx src/tests/e2e/gemini-integration/runner.ts --category=memory` |
| `pnpm test:gemini:prompts` | `npx tsx src/tests/e2e/gemini-integration/runner.ts --category=system_...` |
| `pnpm test:gemini:report` | `npx tsx src/tests/e2e/gemini-integration/smart-runner.ts --slow --cat...` |
| `pnpm test:gemini:run` | `npx tsx src/tests/e2e/gemini-integration/runner.ts` |
| `pnpm test:gemini:smart` | `npx tsx src/tests/e2e/gemini-integration/smart-runner.ts` |
| `pnpm test:gemini:smart:slow` | `npx tsx src/tests/e2e/gemini-integration/smart-runner.ts --slow --ver...` |
| `pnpm test:gemini:tools` | `npx tsx src/tests/e2e/gemini-integration/runner.ts --category=tool_ca...` |
| `pnpm test:gemini:trace` | `npx tsx src/tests/e2e/gemini-integration/smart-runner.ts --trace-tool...` |
| `pnpm test:gemini:verbose` | `npx tsx src/tests/e2e/gemini-integration/runner.ts --verbose` |
| `pnpm test:integration` | `vitest run --config vitest.config.integration.ts` |
| `pnpm test:integrations` | `npx env-cmd -f .env npx tsx apps/cli/src/commands/test/test-all-integ...` |
| `pnpm test:integrations:live` | `npx env-cmd -f .env npx tsx apps/cli/src/commands/test/test-all-integ...` |
| `pnpm test:integrations:nightly` | `npx env-cmd -f .env npx tsx apps/cli/src/commands/test/test-all-integ...` |
| `pnpm test:memory:recall` | `vitest run src/memory/__tests__/memory-recall-golden.test.ts` |
| `pnpm test:memory:resolver` | `vitest run src/memory/entity-store/__tests__/entity-resolver.test.ts` |
| `pnpm test:outbound-call` | `npx tsx scripts/test-outbound-call.ts` |
| `pnpm test:outbound-call:dry-run` | `npx tsx scripts/test-outbound-call.ts --dry-run` |
| `pnpm test:outreach` | `vitest run src/tools/__tests__/outreach-synthetic-e2e.test.ts` |
| `pnpm test:outreach:llm` | `npx tsx scripts/test-outreach-llm.ts` |
| `pnpm test:outreach:llm:verbose` | `npx tsx scripts/test-outreach-llm.ts --verbose` |
| `pnpm test:performance` | `vitest run tests/performance/` |
| `pnpm test:platform` | `npx tsx scripts/test-platform-synthetic.ts` |
| `pnpm test:platform:habit` | `npx tsx scripts/test-platform-synthetic.ts --system=habit --verbose` |
| `pnpm test:platform:handoff` | `npx tsx scripts/test-platform-synthetic.ts --system=handoff --verbose` |
| `pnpm test:platform:router` | `npx tsx scripts/test-platform-synthetic.ts --system=semantic-router -...` |
| `pnpm test:platform:verbose` | `npx tsx scripts/test-platform-synthetic.ts --verbose` |
| `pnpm test:pubsub` | `bash scripts/test-pubsub-e2e.sh --local` |
| `pnpm test:pubsub:prod` | `bash scripts/test-pubsub-e2e.sh --prod` |
| `pnpm test:quick` | `npx tsx apps/cli/src/commands/test/test.ts quick` |
| `pnpm test:real-home` | `vitest run tests/integration/real-home/real-home.test.ts` |
| `pnpm test:real-home:control` | `vitest run tests/integration/real-home/real-home.test.ts --testNamePa...` |
| `pnpm test:real-home:discover` | `vitest run tests/integration/real-home/real-home.test.ts -t 'Device D...` |
| `pnpm test:real-home:dry` | `DRY_RUN=true vitest run tests/integration/real-home/real-home.test.ts` |
| `pnpm test:real-home:status` | `vitest run tests/integration/real-home/real-home.test.ts -t 'Connecti...` |
| `pnpm test:real-home:vibe` | `vitest run tests/integration/real-home/real-home.test.ts --testNamePa...` |
| `pnpm test:semantic` | `npx tsx src/tests/semantic-coherence/run-tests.ts` |
| `pnpm test:semantic:memory` | `npx tsx src/tests/semantic-coherence/run-tests.ts --category semantic...` |
| `pnpm test:semantic:naming` | `npx tsx src/tests/semantic-coherence/run-tests.ts --category domain-n...` |
| `pnpm test:semantic:philosophy` | `npx tsx src/tests/semantic-coherence/run-tests.ts --category architec...` |
| `pnpm test:semantic:report` | `npx tsx src/tests/semantic-coherence/run-tests.ts --quiet` |
| `pnpm test:semantic:wiring` | `npx tsx src/tests/semantic-coherence/run-tests.ts --category integrat...` |
| `pnpm test:smoke` | `npx tsx apps/cli/src/commands/test/test.ts smoke` |
| `pnpm test:storage` | `npx tsx apps/cli/src/commands/test/test-storage.ts` |
| `pnpm test:synthetic` | `npx tsx src/cli/commands/synthetic-e2e.ts` |
| `pnpm test:synthetic:all` | `npx tsx src/cli/commands/synthetic-e2e.ts --execute --report --verbose` |
| `pnpm test:synthetic:concierge` | `npx tsx tests/synthetic/runner/concierge-test-runner.ts` |
| `pnpm test:synthetic:concierge:dining` | `npx tsx tests/synthetic/runner/concierge-test-runner.ts --category=di...` |
| `pnpm test:synthetic:concierge:healthcare` | `npx tsx tests/synthetic/runner/concierge-test-runner.ts --category=he...` |
| `pnpm test:synthetic:concierge:quick` | `npx tsx tests/synthetic/runner/concierge-test-runner.ts --quick` |
| `pnpm test:synthetic:concierge:verbose` | `npx tsx tests/synthetic/runner/concierge-test-runner.ts --verbose` |
| `pnpm test:synthetic:critical` | `npx tsx src/cli/commands/synthetic-e2e.ts --critical --execute --report` |
| `pnpm test:synthetic:memory` | `npx tsx src/cli/commands/synthetic-e2e.ts --storage --retrieve --memo...` |
| `pnpm test:synthetic:music` | `npx tsx src/cli/commands/synthetic-e2e.ts --music --execute --verbose` |
| `pnpm test:synthetic:vibe` | `vitest run tests/synthetic/vibe-synthetic-e2e.test.ts` |
| `pnpm test:synthetic:weather` | `npx tsx src/cli/commands/synthetic-e2e.ts --weather --execute --verbose` |
| `pnpm test:ui` | `vitest --ui` |
| `pnpm test:unit` | `vitest run --config vitest.config.unit.ts` |
| `pnpm test:unit:coverage` | `NODE_OPTIONS='--max-old-space-size=8192' vitest run --config vitest.c...` |
| `pnpm test:voice` | `npx tsx apps/cli/src/commands/test/test-voice-e2e.ts` |
| `pnpm test:voice:prod` | `npx tsx apps/cli/src/commands/test/test-voice-e2e.ts --prod` |
| `pnpm test:watch` | `vitest` |
| `pnpm validate` | `npx tsx apps/cli/src/commands/validate/validate.ts` |
| `pnpm validate:admin` | `npx tsx apps/cli/src/commands/validate/validate.ts admin-dashboards` |
| `pnpm validate:admin:prod` | `npx tsx -e "import('./apps/cli/src/commands/validate/validate-admin-d...` |
| `pnpm validate:all` | `npx tsx apps/cli/src/commands/validate/validate.ts all` |
| `pnpm validate:e2e` | `npx tsx apps/cli/src/commands/validate/validate-e2e.ts` |
| `pnpm validate:e2e:ci` | `npx tsx apps/cli/src/commands/validate/validate-e2e.ts --ci` |
| `pnpm validate:e2e:json` | `npx tsx apps/cli/src/commands/validate/validate-e2e.ts --report json` |
| `pnpm validate:humanization` | `npx tsx apps/cli/src/commands/validate/validate.ts humanization` |
| `pnpm validate:integrations` | `npx tsx apps/cli/src/commands/validate/validate.ts integrations` |
| `pnpm validate:persistence` | `npx tsx apps/cli/src/commands/validate/validate.ts persistence` |
| `pnpm validate:tools` | `npx tsx scripts/validate-tool-registry.ts` |
| `pnpm validate:voices` | `npx tsx apps/cli/src/commands/validate/validate.ts voices` |

## Code Quality & Audits

Typechecking, linting, formatting, ratchets, and audits.

| Script | Command |
| --- | --- |
| `pnpm audit` | `npx tsx apps/cli/src/commands/quality/audit.ts` |
| `pnpm audit:a11y` | `npx tsx apps/cli/src/commands/quality/audit.ts a11y` |
| `pnpm audit:all` | `npx tsx apps/cli/src/commands/quality/audit.ts all` |
| `pnpm audit:architecture` | `npx tsx apps/cli/src/commands/quality/audit.ts architecture` |
| `pnpm audit:bth` | `npx tsx scripts/audit-better-than-human.ts` |
| `pnpm audit:health` | `npx tsx apps/cli/src/commands/quality/audit-health-check.ts` |
| `pnpm audit:legacy` | `npx tsx apps/cli/src/commands/quality/audit.ts legacy` |
| `pnpm audit:quality` | `npx tsx apps/cli/src/commands/quality/audit.ts quality` |
| `pnpm audit:todos` | `npx tsx scripts/audit-todos.ts` |
| `pnpm audit:todos:critical` | `npx tsx scripts/audit-todos.ts --critical` |
| `pnpm audit:todos:stale` | `npx tsx scripts/audit-todos.ts --stale` |
| `pnpm ci:all` | `pnpm ci:review && pnpm ci:api-diff && pnpm ci:bundle && pnpm ci:security` |
| `pnpm ci:api-diff` | `npx tsx apps/cli/src/index.ts api diff` |
| `pnpm ci:bundle` | `npx tsx apps/cli/src/index.ts perf budget` |
| `pnpm ci:cost-forecast` | `npx tsx apps/cli/src/index.ts costs-ai forecast` |
| `pnpm ci:deps` | `npx tsx apps/cli/src/index.ts deps-ai update` |
| `pnpm ci:quality-gates` | `npx tsx scripts/ci-quality-gates.ts` |
| `pnpm ci:quality-gates:strict` | `npx tsx scripts/ci-quality-gates.ts --strict` |
| `pnpm ci:release-notes` | `npx tsx apps/cli/src/index.ts release-auto notes` |
| `pnpm ci:review` | `npx tsx apps/cli/src/index.ts review full` |
| `pnpm ci:security` | `npx tsx apps/cli/src/index.ts security scan` |
| `pnpm debt` | `npx tsx apps/cli/src/commands/quality/tech-debt.ts` |
| `pnpm debt:json` | `npx tsx apps/cli/src/commands/quality/tech-debt.ts --json` |
| `pnpm debt:markdown` | `npx tsx apps/cli/src/commands/quality/tech-debt.ts --markdown` |
| `pnpm format` | `prettier --write "src/**/*.{ts,tsx,json}"` |
| `pnpm format:check` | `prettier --check "src/**/*.{ts,tsx,json}"` |
| `pnpm lint` | `NODE_OPTIONS='--max-old-space-size=8192' eslint --cache 'src/*/*.ts' ...` |
| `pnpm lint:design` | `eslint --config eslint.design.config.mjs apps/web/src packages/ferni-...` |
| `pnpm lint:design:fix` | `eslint --config eslint.design.config.mjs apps/web/src packages/ferni-...` |
| `pnpm lint:fix` | `NODE_OPTIONS='--max-old-space-size=8192' eslint --cache --fix 'src/*/...` |
| `pnpm quality` | `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` |
| `pnpm quality:a11y` | `node design-system/fix-accessibility.js` |
| `pnpm quality:a11y:fix` | `node design-system/fix-accessibility.js --fix` |
| `pnpm quality:arch` | `npx tsx apps/cli/src/commands/quality/architecture-gate.ts` |
| `pnpm quality:baseline-shrink` | `npx tsx apps/cli/src/commands/quality/baseline-shrink.ts` |
| `pnpm quality:check` | `npx tsx apps/cli/src/commands/quality/code-quality-check.ts` |
| `pnpm quality:comms-types` | `npx tsx scripts/check-comms-types.ts` |
| `pnpm quality:dead-code` | `npx tsx apps/cli/src/commands/quality/knip-ratchet.ts` |
| `pnpm quality:decisions` | `npx tsx apps/cli/src/commands/quality/decision-gate.ts` |
| `pnpm quality:deploy` | `npx tsx apps/cli/src/commands/quality/check-deploy-safety.ts --all` |
| `pnpm quality:dups` | `npx tsx apps/cli/src/commands/quality/semantic-duplicates.ts` |
| `pnpm quality:firestore` | `npx tsx scripts/check-unsafe-firestore.ts` |
| `pnpm quality:fix-all` | `node design-system/fix-all-ui-issues.js --fix` |
| `pnpm quality:format` | `npx tsx apps/cli/src/commands/quality/format-ratchet.ts` |
| `pnpm quality:full` | `pnpm quality && pnpm quality:check && pnpm quality:arch && pnpm brand...` |
| `pnpm quality:knip` | `npx tsx apps/cli/src/commands/quality/knip-ratchet.ts` |
| `pnpm quality:lint-coverage` | `npx tsx apps/cli/src/commands/quality/lint-coverage-ratchet.ts` |
| `pnpm quality:lint-tests` | `NODE_OPTIONS='--max-old-space-size=8192' npx tsx apps/cli/src/command...` |
| `pnpm quality:mock-paths` | `npx tsx apps/cli/src/commands/quality/mock-paths.ts` |
| `pnpm quality:module-state` | `npx tsx apps/cli/src/commands/quality/module-state-check.ts --max=4` |
| `pnpm quality:perf` | `node design-system/fix-performance.js` |
| `pnpm quality:ui` | `node design-system/check-ui-compliance.js` |
| `pnpm quality:ui:fix` | `node design-system/check-ui-compliance.js --fix` |
| `pnpm quality:ui:summary` | `node design-system/check-ui-compliance.js --summary` |
| `pnpm typecheck` | `tsx src/config/generated-lists.ts && NODE_OPTIONS='--max-old-space-si...` |
| `pnpm typecheck:memory-eval` | `tsx src/config/generated-lists.ts && NODE_OPTIONS='--max-old-space-si...` |

## Feature Flags

Flag creation, manifest generation, expiry, and graduation checks.

| Script | Command |
| --- | --- |
| `pnpm flags:dry-run` | `npx tsx apps/cli/src/commands/jobs/enable-all-flags.ts --dry-run` |
| `pnpm flags:dump` | `npx tsx scripts/flags/dump.ts` |
| `pnpm flags:enable-all` | `npx tsx apps/cli/src/commands/jobs/enable-all-flags.ts` |
| `pnpm flags:expiry` | `npx tsx scripts/flags/expiry.ts` |
| `pnpm flags:gen` | `pnpm gen:lists` |
| `pnpm flags:graduation` | `npx tsx scripts/ci/flag-graduation-check.ts` |
| `pnpm flags:migrate` | `npx tsx scripts/flags/migrate-branch.ts` |
| `pnpm flags:move` | `npx tsx scripts/flags/move-to-files.ts` |
| `pnpm flags:new` | `npx tsx scripts/flags/new-flag.ts` |
| `pnpm flags:report` | `npx tsx apps/cli/src/commands/jobs/enable-all-flags.ts --report` |
| `pnpm flags:reset` | `npx tsx apps/cli/src/commands/jobs/enable-all-flags.ts --reset` |
| `pnpm flags:save-env` | `npx tsx apps/cli/src/commands/jobs/enable-all-flags.ts --save-env` |

## Design System & Brand

Design tokens, icons, i18n, brand checks, and Storybook.

| Script | Command |
| --- | --- |
| `pnpm brand:check` | `node design-system/check-brand.js` |
| `pnpm brand:check:all` | `npx tsx apps/cli/src/commands/quality/check-brand-compliance.ts --all` |
| `pnpm brand:validate` | `curl -s -X POST https://app.ferni.ai/api/brand/validate -H 'Content-T...` |
| `pnpm design-system:dev` | `node design-system/dev-server.js` |
| `pnpm design-system:test` | `npx playwright test --config=design-system/playwright.config.ts` |
| `pnpm design-system:test:update` | `npx playwright test --config=design-system/playwright.config.ts --upd...` |
| `pnpm design:ai-fix` | `node design-system/ai-fix.js` |
| `pnpm design:ai-fix:batch` | `node design-system/ai-fix.js --batch` |
| `pnpm design:ai-fix:preview` | `node design-system/ai-fix.js --preview` |
| `pnpm design:analyze` | `cd design-system && pnpm tokens:analyze` |
| `pnpm design:check` | `node design-system/check-design-compliance.js` |
| `pnpm design:check:priority` | `node design-system/check-design-compliance.js --priority` |
| `pnpm design:check:staged` | `node design-system/check-design-compliance.js --staged` |
| `pnpm design:fix` | `node design-system/check-design-compliance.js --fix` |
| `pnpm design:fix:priority` | `node design-system/check-design-compliance.js --fix --priority` |
| `pnpm design:health` | `cd design-system && pnpm health` |
| `pnpm design:health:json` | `cd design-system && pnpm health:json` |
| `pnpm design:playground` | `cd design-system && pnpm playground` |
| `pnpm favicons:generate` | `npx tsx scripts/generate-favicons.ts` |
| `pnpm favicons:gif` | `npx tsx scripts/generate-favicons.ts --gif-only` |
| `pnpm i18n:check` | `node design-system/check-i18n.js` |
| `pnpm i18n:sync` | `node design-system/i18n-sync.js` |
| `pnpm icons:regenerate` | `npx tsx scripts/regenerate-icons.ts` |
| `pnpm storybook` | `cd design-system && pnpm storybook` |
| `pnpm storybook:build` | `cd design-system && pnpm build-storybook` |
| `pnpm sync:promo` | `node design-system/sync-promo-tokens.js` |
| `pnpm tokens:check` | `node design-system/check-drift.js` |
| `pnpm tokens:drift` | `node design-system/check-generated-drift.js` |
| `pnpm tokens:sync` | `pnpm build:design-system && pnpm sync:promo && echo '✅ All tokens syn...` |
| `pnpm tokens:version` | `node design-system/version-tokens.js` |
| `pnpm tokens:watch` | `node design-system/watch-tokens.js` |

## Tools, Agents & Personas

Tool schemas, routing reports, personas, and agent CLI commands.

| Script | Command |
| --- | --- |
| `pnpm agents` | `npx tsx src/cli/agent-manager.ts` |
| `pnpm agents:create` | `npx tsx src/cli/agent-manager.ts create` |
| `pnpm agents:list` | `npx tsx src/cli/agent-manager.ts list` |
| `pnpm agents:validate` | `npx tsx src/cli/agent-manager.ts validate` |
| `pnpm bridge:coverage` | `npx tsx -e "import('./src/tools/semantic-router/domain-bridge/index.j...` |
| `pnpm persona` | `npx tsx src/cli/persona-cli.ts` |
| `pnpm persona:build` | `npx tsx src/cli/persona-cli.ts build` |
| `pnpm persona:list` | `npx tsx src/cli/persona-cli.ts list` |
| `pnpm persona:validate` | `npx tsx src/cli/persona-cli.ts validate` |
| `pnpm semantic:learn` | `npx tsx -e "import { runBatchLearning } from './src/tools/semantic-ro...` |
| `pnpm tool:generate` | `npx tsx src/tests/e2e/synthetic-tool-testing/tool-test-generator.ts -...` |
| `pnpm tool:patterns` | `npx tsx scripts/generate-tool-patterns.ts` |
| `pnpm tool:test` | `npx tsx src/tests/e2e/synthetic-tool-testing/tool-test-generator.ts` |
| `pnpm tool:validate` | `npx tsx src/tests/e2e/synthetic-tool-testing/quick-tool-validation.ts` |
| `pnpm tools:activate` | `npx tsx src/cli/tools-report.ts activate` |
| `pnpm tools:alerts` | `npx tsx src/cli/tools-report.ts alerts` |
| `pnpm tools:analyze` | `npx tsx scripts/analyze-tool-usage.ts` |
| `pnpm tools:benchmark` | `npx tsx src/cli/tools-report.ts benchmark` |
| `pnpm tools:deactivate` | `npx tsx src/cli/tools-report.ts deactivate` |
| `pnpm tools:deprecation` | `npx tsx src/cli/tools-report.ts deprecation` |
| `pnpm tools:descriptions:report` | `npx tsx scripts/migrate-tool-descriptions.ts --report` |
| `pnpm tools:experiments` | `npx tsx src/cli/tools-report.ts experiments` |
| `pnpm tools:extract` | `npx tsx scripts/extract-all-tools.ts` |
| `pnpm tools:health` | `npx tsx src/cli/tools-report.ts health` |
| `pnpm tools:help` | `npx tsx src/cli/tools-report.ts help` |
| `pnpm tools:optimizer` | `npx tsx src/cli/tools-report.ts optimizer` |
| `pnpm tools:patterns` | `npx tsx src/cli/tools-report.ts patterns` |
| `pnpm tools:recommendations` | `npx tsx src/cli/tools-report.ts recommendations` |
| `pnpm tools:report` | `npx tsx src/cli/tools-report.ts` |
| `pnpm tools:route` | `npx tsx src/cli/tools-report.ts route` |
| `pnpm tools:schemas:check` | `npx tsx scripts/tools/generate-all.ts --check` |
| `pnpm tools:schemas:declarations` | `npx tsx scripts/tools/generate-gemini-declarations.ts` |
| `pnpm tools:schemas:generate` | `npx tsx scripts/tools/generate-all.ts` |
| `pnpm tools:schemas:markdown` | `npx tsx scripts/tools/generate-markdown-docs.ts` |
| `pnpm tools:schemas:validate` | `npx tsx scripts/tools/validate-tool-schemas.ts` |
| `pnpm tools:update` | `npx tsx scripts/migrate-tool-descriptions.ts --update` |
| `pnpm tools:validate` | `npx tsx scripts/validate-tools.ts` |
| `pnpm tools:versions` | `npx tsx src/cli/tools-report.ts versions` |

## Build & Generation

Build pipelines, bundles, Turbo tasks, and code/doc generators.

| Script | Command |
| --- | --- |
| `pnpm build:agent-bundle` | `npx tsx apps/cli/src/commands/build/bundle-agent.ts` |
| `pnpm build:animation-constants` | `node design-system/generate-animation-constants.js` |
| `pnpm build:apps` | `npx tsx apps/cli/src/commands/build/build.ts apps` |
| `pnpm build:assets` | `node design-system/build-assets.js` |
| `pnpm build:avatar-images` | `node design-system/generate-avatar-images.js` |
| `pnpm build:brand-tokens` | `node design-system/generate-brand-tokens.js` |
| `pnpm build:bundle` | `npx tsx apps/cli/src/commands/build/build-bundle.ts` |
| `pnpm build:cli` | `npx tsx apps/cli/src/commands/build/build.ts` |
| `pnpm build:content-tokens` | `node design-system/generate-content-tokens.js` |
| `pnpm build:design-system` | `pnpm build:tokens && pnpm build:persona-colors && pnpm build:avatar-i...` |
| `pnpm build:expressions` | `node design-system/generate-expressions.js` |
| `pnpm build:fast` | `pnpm build:tool-tiers && npx tsx apps/cli/src/commands/build/build-fa...` |
| `pnpm build:fast:types` | `npx tsx apps/cli/src/commands/build/build-fast.ts --types` |
| `pnpm build:fast:watch` | `npx tsx apps/cli/src/commands/build/build-fast.ts --watch` |
| `pnpm build:frontend` | `npx tsx apps/cli/src/commands/build/build.ts frontend` |
| `pnpm build:ios` | `npx tsx apps/cli/src/commands/build/build.ts ios` |
| `pnpm build:persona-colors` | `node design-system/generate-persona-colors.js` |
| `pnpm build:prod` | `pnpm build:fast && pnpm build:bundle` |
| `pnpm build:production` | `pnpm build:fast && pnpm build:agent-bundle` |
| `pnpm build:sequences` | `node design-system/generate-sequences.js` |
| `pnpm build:sounds` | `node design-system/generate-sounds.js` |
| `pnpm build:store-assets` | `npx tsx apps/cli/src/commands/build/build.ts store-assets` |
| `pnpm build:sync` | `npx tsx apps/cli/src/commands/build/build.ts sync` |
| `pnpm build:tailwind-config` | `node design-system/generate-tailwind-config.js` |
| `pnpm build:tokens` | `node design-system/build.js` |
| `pnpm build:tool-embeddings` | `npx tsx scripts/build-tool-embeddings.ts` |
| `pnpm build:tool-manifest` | `npx tsx scripts/build-tool-manifest.ts` |
| `pnpm build:tool-tiers` | `node scripts/generate-tool-tiers.js` |
| `pnpm build:tools` | `pnpm build:tool-manifest && pnpm build:tool-embeddings` |
| `pnpm bundle:analyze` | `cd apps/web && pnpm build && npx vite-bundle-visualizer` |
| `pnpm docs:capabilities` | `npx tsx apps/cli/src/commands/quality/capabilities-doc.ts` |
| `pnpm docs:map` | `npx tsx apps/cli/src/commands/quality/docs-map.ts` |
| `pnpm generate` | `npx tsx apps/cli/src/commands/generate/generate.ts` |
| `pnpm generate:all` | `npx tsx apps/cli/src/commands/generate/generate.ts all` |
| `pnpm generate:api-docs` | `npx tsx apps/cli/src/commands/generate/generate-api-docs.ts` |
| `pnpm generate:design-system` | `npx tsx apps/cli/src/commands/generate/generate.ts design-system` |
| `pnpm generate:env` | `npx tsx apps/cli/src/commands/generate/generate.ts env` |
| `pnpm generate:marketing` | `npx tsx apps/cli/src/commands/generate/generate.ts marketing` |
| `pnpm generate:personas` | `npx tsx apps/cli/src/commands/generate/generate.ts personas` |
| `pnpm generate:scripts-doc` | `npx tsx apps/cli/src/commands/generate/generate-scripts-doc.ts` |
| `pnpm generate:vapid` | `npx tsx apps/cli/src/commands/generate/generate.ts vapid` |
| `pnpm prebuild:frontend` | `pnpm build:design-system && pnpm generate:personas` |
| `pnpm turbo:build` | `turbo build` |
| `pnpm turbo:build:fast` | `turbo build:fast` |
| `pnpm turbo:link` | `turbo link` |
| `pnpm turbo:lint` | `turbo lint` |
| `pnpm turbo:login` | `turbo login` |
| `pnpm turbo:test` | `turbo test` |
| `pnpm turbo:typecheck` | `turbo typecheck` |

## Deployment, Ops & Release

Deployments, rollouts, operations, infrastructure, and release checks.

| Script | Command |
| --- | --- |
| `pnpm backup` | `pnpm ferni backup` |
| `pnpm backup:create` | `pnpm ferni backup create` |
| `pnpm backup:list` | `pnpm ferni backup list` |
| `pnpm backup:restore` | `pnpm ferni backup restore` |
| `pnpm deploy` | `pnpm ferni deploy` |
| `pnpm deploy:context` | `bash infrastructure/scripts/deploy-context.sh` |
| `pnpm deploy:design-system` | `cd apps/website/design-system-portal && npm ci && pnpm build && fireb...` |
| `pnpm deploy:developers` | `cd apps/website/developers-portal && npm ci && pnpm build && firebase...` |
| `pnpm deploy:help` | `pnpm ferni deploy --help` |
| `pnpm deploy:marketplace` | `cd apps/website/marketplace-portal && npm ci && pnpm build && firebas...` |
| `pnpm deploy:marketplace-scheduler` | `bash scripts/deploy-marketplace-scheduler.sh` |
| `pnpm deploy:marketplace-scheduler:dry-run` | `bash scripts/deploy-marketplace-scheduler.sh --dry-run` |
| `pnpm deploy:worker` | `bash scripts/deploy-worker.sh` |
| `pnpm deploy:workers` | `bash infrastructure/scripts/deploy-workers.sh` |
| `pnpm docker:build` | `docker build -f docker/Dockerfile.agent -t voice-agent .` |
| `pnpm docker:run` | `docker run --env-file .env -p 8080:8080 voice-agent` |
| `pnpm infra:health` | `bash infrastructure/scripts/check-scaling-health.sh` |
| `pnpm infra:setup-pubsub` | `bash infrastructure/scripts/setup-pubsub.sh` |
| `pnpm infra:terraform` | `cd infrastructure/terraform && terraform init && terraform apply` |
| `pnpm job:all` | `npx tsx apps/cli/src/commands/jobs/run-job.ts all` |
| `pnpm job:check-in` | `npx tsx apps/cli/src/commands/jobs/run-job.ts checkInNudge` |
| `pnpm job:daily-warnings` | `npx tsx apps/cli/src/commands/jobs/run-job.ts dailyWarningCheck` |
| `pnpm job:weekly-ant` | `npx tsx apps/cli/src/commands/jobs/run-job.ts weeklyANTReport` |
| `pnpm job:wisdom` | `npx tsx apps/cli/src/commands/jobs/run-job.ts wisdomAggregation` |
| `pnpm ops:deploy:scheduler` | `npx tsx scripts/deploy-cloud-scheduler.ts` |
| `pnpm ops:deploy:scheduler:dry-run` | `npx tsx scripts/deploy-cloud-scheduler.ts --dry-run` |
| `pnpm ops:diagnose` | `npx tsx apps/cli/src/commands/ops/diagnose-disconnects.ts` |
| `pnpm ops:health` | `npx tsx apps/cli/src/commands/ops/health-check.ts` |
| `pnpm ops:health:alert` | `npx tsx apps/cli/src/commands/ops/health-check.ts --alert` |
| `pnpm ops:logs` | `pnpm ferni logs agent` |
| `pnpm ops:logs:errors` | `pnpm ferni logs agent --errors` |
| `pnpm ops:profiles` | `npx tsx scripts/analyze-profiles.ts` |
| `pnpm ops:profiles:clean` | `npx tsx scripts/delete-stale-profiles.ts` |
| `pnpm ops:scheduler-drift` | `tsx scripts/ops/scheduler-drift.ts` |
| `pnpm ops:secrets-parity` | `tsx scripts/ops/secrets-parity.ts` |
| `pnpm ops:semantic-backfill` | `npx tsx scripts/backfill-semantic-index.ts` |
| `pnpm ops:semantic-backfill:dry-run` | `npx tsx scripts/backfill-semantic-index.ts --dry-run` |
| `pnpm ops:semantic-deploy` | `npx tsx scripts/deploy-semantic-store.ts` |
| `pnpm ops:semantic-deploy:dry-run` | `npx tsx scripts/deploy-semantic-store.ts --dry-run` |
| `pnpm ops:semantic-deploy:skip-deploy` | `npx tsx scripts/deploy-semantic-store.ts --skip-deploy` |
| `pnpm ops:semantic-health` | `curl -s https://app.ferni.ai/api/semantic-store/health \| jq` |
| `pnpm ops:setup` | `./scripts/setup-monitoring.sh` |
| `pnpm ops:setup-scheduler` | `npx tsx apps/cli/src/commands/ops/setup-health-scheduler.ts` |
| `pnpm ops:ttl-cleanup` | `npx tsx src/services/data-layer/ttl-cleanup.ts` |
| `pnpm ops:ttl-cleanup:dry-run` | `DRY_RUN=true npx tsx src/services/data-layer/ttl-cleanup.ts` |
| `pnpm ops:zombies` | `npx tsx apps/cli/src/commands/ops/cleanup-zombies.ts` |
| `pnpm ops:zombies:fix` | `npx tsx apps/cli/src/commands/ops/cleanup-zombies.ts --fix` |
| `pnpm release:conflict-map` | `tsx scripts/release/conflict-map.ts` |
| `pnpm release:next-batch` | `tsx scripts/release/merge-train-order.ts --next-batch` |
| `pnpm release:train-status` | `tsx scripts/release/merge-train-order.ts` |
| `pnpm release:wave-check` | `tsx scripts/release/wave-integration-check.ts` |
| `pnpm rollout` | `npx tsx apps/cli/src/commands/deploy/rollout.ts` |
| `pnpm rollout:advance` | `npx tsx apps/cli/src/commands/deploy/rollout.ts advance` |
| `pnpm rollout:list` | `npx tsx apps/cli/src/commands/deploy/rollout.ts list` |
| `pnpm rollout:presets` | `npx tsx apps/cli/src/commands/deploy/rollout.ts presets` |
| `pnpm rollout:rollback` | `npx tsx apps/cli/src/commands/deploy/rollout.ts rollback` |
| `pnpm rollout:start` | `npx tsx apps/cli/src/commands/deploy/rollout.ts start` |
| `pnpm rollout:status` | `npx tsx apps/cli/src/commands/deploy/rollout.ts status` |
| `pnpm warmup:agent` | `bash scripts/warmup-agent.sh` |

## Setup & Environment

Local setup, secrets sync, services, and environment tooling.

| Script | Command |
| --- | --- |
| `pnpm ecobee:auth` | `npx tsx scripts/ecobee-auth.ts` |
| `pnpm ecobee:status` | `npx tsx scripts/ecobee-auth.ts --status` |
| `pnpm env:generate` | `npx tsx apps/cli/src/commands/setup/generate-env-example.ts` |
| `pnpm env:report` | `npx tsx apps/cli/src/commands/setup/generate-env-example.ts --report` |
| `pnpm sandbox` | `docker compose -f docker-compose.local.yml up -d && echo '✓ Emulators...` |
| `pnpm secrets:sync` | `npx tsx apps/cli/src/commands/setup/sync-secrets-to-env.ts` |
| `pnpm seed:memory` | `npx tsx scripts/seed-memory-data.ts` |
| `pnpm seed:memory:clear` | `npx tsx scripts/seed-memory-data.ts test-user-dev --clear` |
| `pnpm service:personas` | `node dist/services/persona-service/server.js` |
| `pnpm service:tools` | `node dist/services/tool-service/server.js` |
| `pnpm services:down` | `docker compose -f docker-compose.local.yml down` |
| `pnpm services:logs` | `docker compose -f docker-compose.local.yml logs -f` |
| `pnpm services:up` | `docker compose -f docker-compose.local.yml up -d` |
| `pnpm setup` | `npx tsx apps/cli/src/commands/setup/setup.ts` |
| `pnpm setup:all` | `npx tsx apps/cli/src/commands/setup/setup.ts all` |
| `pnpm setup:firestore` | `npx tsx apps/cli/src/commands/setup/setup.ts firestore` |
| `pnpm setup:github` | `npx tsx apps/cli/src/commands/setup/setup.ts github` |
| `pnpm setup:help` | `npx tsx apps/cli/src/commands/setup/setup.ts --help` |
| `pnpm setup:icons` | `npx tsx apps/cli/src/commands/setup/setup.ts icons` |
| `pnpm setup:llm-scheduler` | `npx tsx apps/cli/src/commands/setup/setup-llm-content-scheduler.ts` |
| `pnpm setup:llm-scheduler:delete` | `npx tsx apps/cli/src/commands/setup/setup-llm-content-scheduler.ts --...` |
| `pnpm setup:llm-scheduler:dry-run` | `npx tsx apps/cli/src/commands/setup/setup-llm-content-scheduler.ts --...` |
| `pnpm setup:local` | `npx tsx apps/cli/src/commands/setup/setup.ts local` |
| `pnpm setup:persistence` | `npx tsx apps/cli/src/commands/setup/setup.ts persistence` |
| `pnpm setup:pubsub` | `bash scripts/setup-pubsub-infrastructure.sh` |
| `pnpm setup:pubsub:dry-run` | `bash scripts/setup-pubsub-infrastructure.sh --dry-run` |
| `pnpm setup:signing` | `npx tsx apps/cli/src/commands/setup/setup.ts signing` |
| `pnpm setup:slack` | `npx tsx apps/cli/src/commands/setup/setup.ts slack` |
| `pnpm smart-home:setup` | `npx tsx scripts/setup-smart-home.ts` |

## Other Scripts

| Script | Command |
| --- | --- |
| `pnpm cleanup:calendar-tokens` | `npx tsx apps/cli/src/commands/ops/cleanup-test-calendar-tokens.ts` |
| `pnpm crisis:baseline` | `LOG_LEVEL=silent tsx scripts/crisis-eval/baseline/generate.ts` |
| `pnpm devblog:changelog` | `node scripts/generate-changelog-post.js` |
| `pnpm devblog:changelog:dry` | `node scripts/generate-changelog-post.js --dry-run` |
| `pnpm devblog:image` | `node scripts/generate-dev-blog-image.js` |
| `pnpm devblog:images:batch` | `node scripts/generate-dev-blog-image.js --batch` |
| `pnpm devblog:newsletter` | `node scripts/generate-weekly-digest.js` |
| `pnpm devblog:newsletter:preview` | `node scripts/generate-weekly-digest.js --preview` |
| `pnpm devblog:social` | `node scripts/generate-social-snippets.js --recent` |
| `pnpm devblog:social:batch` | `node scripts/generate-social-snippets.js --batch` |
| `pnpm ferni` | `npx tsx apps/cli/src/index.ts` |
| `pnpm ferni:binary` | `npx tsx apps/cli/src/commands/build/build-cli-binary.ts` |
| `pnpm ferni:binary:release` | `npx tsx apps/cli/src/commands/build/build-cli-binary.ts --release` |
| `pnpm ferni:health` | `npx tsx apps/cli/src/index.ts health` |
| `pnpm landing:generate` | `npx tsx src/scripts/generate-landing-content.ts` |
| `pnpm landing:generate:heroes` | `npx tsx src/scripts/generate-landing-content.ts heroes` |
| `pnpm marketing:calendar` | `npx tsx apps/marketing/scripts/content-calendar.ts` |
| `pnpm marketing:schedule` | `npx tsx apps/marketing/scripts/schedule-buffer.ts` |
| `pnpm marketing:setup` | `pnpm marketing:calendar && pnpm marketing:social` |
| `pnpm marketing:social` | `npx tsx apps/marketing/scripts/generate-social-posts.ts` |
| `pnpm memory:backfill` | `npx tsx src/scripts/backfill-memory-highlights.ts` |
| `pnpm memory:backfill:dry-run` | `npx tsx src/scripts/backfill-memory-highlights.ts --dry-run` |
| `pnpm postinstall` | `([ ! -f apps/cli/src/commands/patch/livekit-timeout.ts ] \|\| tsx app...` |
| `pnpm prepare` | `git config core.hooksPath .husky \|\| true` |

---

## Additional Resources

- [AGENTS.md](./AGENTS.md) — current stack, shipping rules, and conventions
- [ONBOARDING.md](./ONBOARDING.md) — local setup and first PR walkthrough
- [docs/decisions/register.md](./docs/decisions/register.md) — CI-enforced product and design decisions
- [docs/runbooks/deploy.md](./docs/runbooks/deploy.md) — deploy and rollback runbook
- [docs/README.md](./docs/README.md) — index of living documentation
