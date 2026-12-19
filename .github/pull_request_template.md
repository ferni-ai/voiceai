## Summary
<!-- Brief description of what this PR changes and why -->

## Issue
<!-- Put Closes #N (or Refs #N for a multi-PR wave) -->
Closes #

## Changes Made
-

## Verification
- [ ] Ran `pnpm typecheck` and targeted `pnpm vitest run <path>` (or `pnpm quality`)
- [ ] Tested both flag-off and flag-on states (if gated behind a new flag)
- [ ] Saw each new test fail before the fix (explain how below)
- [ ] Voice behaviour change: ran `voice-eval` on dev and pasted numbers below (if applicable)

## Checklist
- [ ] Branched fresh from `origin/main` (one concern, ≤ ~400 reviewable lines)
- [ ] Follows [AGENTS.md](../AGENTS.md) and [docs/decisions/register.md](../docs/decisions/register.md)
- [ ] New behaviour is behind an off-by-default flag
- [ ] Uses design tokens (`var(--color-*)`) and `createLogger()` (no `console.*`, no `any` / `as any`)
- [ ] No file over 500 lines grew; no dead code left behind

## Screenshots / Eval Output
<!-- Attach screenshots for UI changes or voice-eval numbers for voice changes -->
