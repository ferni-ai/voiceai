---
name: ship-change
description: Ship one small change to Ferni from a fresh branch to merged and checked on dev. Use when starting any code change in this repo, opening a PR, or asked to "ship", "land", "merge" or "get this green". Covers branching from origin/main, flagging unfinished behaviour, PR size, evidence, the merge queue and cleanup.
---

# Ship one change

One concern, one branch, one PR of about 400 reviewable lines or fewer.

## 1. Start from main
Check `gh pr list --state open --json number --jq length` first: past 25,
land open PRs before starting another.
```bash
git fetch origin
git worktree add -b <type>/<slug> .claude/worktrees/<slug> origin/main   # or: git switch -c <type>/<slug> origin/main
cd .claude/worktrees/<slug> && pnpm install --frozen-lockfile
```
Before editing a shared file (a big handler, `run.sh`, `score.mjs`), check open
PRs touching it: `gh pr list --search "<filename>" --state open`. If one is in
flight, build on it after it merges, or message that session.

## 2. Make the change behind a flag when it changes behaviour
- Create a manifest-tracked flag with `pnpm flags:new` (writes `src/config/flags/NAME.ts`,
  defaulting to `off`; commit only that file — the barrel is generated automatically by
  `pnpm gen:lists` and verified by `flag-manifest.test.ts`):
  ```bash
  pnpm flags:new NAME --default off --owner <area> --kind experiment --issue '#123'
  ```
- When the flag is off, behaviour must be byte-for-byte the same, and a test
  must pin that.
- Test both states. A test named for a behaviour must fail if the behaviour
  is missing.

## 3. Prove it
```bash
pnpm typecheck
pnpm vitest run <the tests for the files you touched>
npx prettier --check <changed files>
```
For voice behaviour, also run the `voice-eval` skill on dev and keep the numbers.

## 4. Commit and open the PR
- Subject: `type(scope): lower-case summary` (no camelCase words).
- Body: why (the observed problem), what changed, and evidence: the test
  names, eval numbers before and after, and the flag name and its default.
```bash
git push -u origin <branch>
gh pr create --base main --title "..." --body "..."
gh pr merge <n> --auto        # queue it; no --squash
```
Put `Closes #<issue>` in the body. The pre-push hook and the PR Flow check
block more than 1000 reviewable lines and warn over 400. Split by concern
instead of overriding. Only for a genuinely atomic change: push with
`PUSH_SIZE_OK="<reason>" git push ...` and add the `size/large-ok` label.

## 5. After merge
- Deploy `main` to dev (skill `deploy-agent`), turn the flag on in dev, and
  check it live.
- Remove the worktree: `git worktree remove .claude/worktrees/<slug>`.

## If CI is red
Ask the PR doctor first; it uses no runner:
`node --experimental-strip-types scripts/ci/pr-doctor.ts <pr>` (or `--all`). It
names the cause (OUTDATED, REGENERATE, REAL_FAILURE, RERUN, CONFLICT, or waiting
on the verifier or a lane approval) and the one next step. An OUTDATED PR needs
main merged in, not a code change. Then read the failing job's log
(`gh run view <id> --log-failed`) before changing anything. If several PRs fail the same way, the cause is on main: look for an
existing `ci-health` issue (or open one), fix it once in its own PR, and then
update affected branches (see `AGENTS.md` rule 9 and `docs/agent/operating-model.md`).
