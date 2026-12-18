# Coach call shape, wave 1 (reflect-first listening) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Ferni's blanket "keep asking questions" coaching prompt with a reflect-first reply policy, behind `COACH_REFLECT_FIRST` (off by default), in two PRs: P1a (crisis lane) and P1b (normal lane).

**Architecture:** The coaching owner lives in the existing L3 growth context `src/services/coaching/`, in a new `call-shape/` folder (`domain/` for pure rules, `delivery/` for the prompt injection), exported from `src/services/coaching/index.ts`. The one crisis-lane file, `safety-coaching-builders.ts`, gains one flag-gated early return that hands Ferni's coaching turns to the owner. Every later PR changes only the owner. The flag-off path is untouched, byte for byte.

**Tech Stack:** TypeScript (ESM, `.js` import suffixes), Vitest, `flagOn` from `src/config/env-flag.ts`, the flag generator `pnpm flags:new`.

**Spec:** `docs/plans/2026-12-12-coach-call-shape.md`. Read §5 (L1-L3), §7, §8a and §8b.

**Scope:** Only P1a and P1b, plus a dependency note for P1c. P0-eval is the voice-eval owner's PR (spec in design §8b). P0 is a dev run, not code. P2-P8 each get their own plan when they come up, because each depends on the P0 numbers and P2 also on the commitment work (see the roadmap at the end).

## Global Constraints

- Branch from `origin/main`. At most about 400 reviewable lines per PR. New behaviour behind an off-by-default flag. Tests both flag states.
- Flags are created only with `pnpm flags:new COACH_REFLECT_FIRST --default off --owner intelligence --kind experiment --issue '#1443'`. Commit only `src/config/flags/COACH_REFLECT_FIRST.ts`.
- Text Ferni says has no em dashes, ellipses or stage directions (`speech-markup-notes.ts`).
- Files over 500 lines may not grow. New code goes in new modules. `src/services/coaching/index.ts` is 288 lines; it may take the one option this plan adds.
- Ferni only: when the flag is on, persona ids other than `ferni` keep today's path.
- Voice owns question rate (`TURN_SHAPE`, `QUESTION_PACE`). The coaching policy text never states a question count or rate.
- No reading callers' real transcripts, contacts' text or sealed eval sets. Test text is fictional.
- vitest, tsc, lint and commits run only when heavy runs are allowed (a commit runs the repo-wide hooks).
- P1a is crisis lane (it edits `safety-coaching-builders.ts`): hold label, crisis verify plus safety suites, and the maintainer's own per-PR yes to merge.

## Review Focus

1. **Flag off must be byte-identical to main** for every persona, including the "gently expand" emotion line and the Socratic block. Pinned in Task 2's off-state test.
2. **Non-Ferni personas with the flag on** (`maya-santos`, legacy alias `maya`) must get today's output. Pinned in Task 2.
3. **A task call** ("can you text my sister I'm running late") must not get the coaching policy. Pinned in Task 4: no coaching signal, no policy.
4. **The caller id stays the caller's own** on the new path, never a shared `'unknown'` (the `coaching-caller-id.test.ts` privacy rule). Pinned in Task 2.
5. **analyzeForCoaching side effects are unchanged** on the new path (it records style signals and goals). The owner still calls it exactly once per turn with the same arguments. Pinned in Task 2.

---

### Task 1 (P1a): Question-prompt option on the coaching context

**Files:**

- Modify: `src/services/coaching/index.ts:96-202` (`getCoachingContextForLLM`)
- Test: `src/services/coaching/__tests__/coaching-context-omit-questions.test.ts`

**Interfaces:**

- Produces: `getCoachingContextForLLM(userId, options?: { currentPersona?: PersonaId; userMessage?: string; omitQuestionPrompts?: boolean }): string | null`. When `omitQuestionPrompts` is true, the Socratic block (lines 178-185) and the `[📋 GOAL CHECK-IN OPPORTUNITY]` / `Consider asking:` lines (196-202) are left out. Everything else stays as it is, including the reframe context.

- [ ] **Step 1: Write the failing test**

```ts
// vi.mock('../goal-tracking.js') so getGoalToCheckIn returns
// { checkIn: { question: 'How is the running going?', context: { daysSinceUpdate: 9 } } }
it('default output keeps the Socratic block and the goal check-in', () => {
  const out = getCoachingContextForLLM('uid-a', { userMessage: 'I keep putting off my run' }) ?? '';
  expect(out).toMatch(/QUESTIONING, not advising/);
  expect(out).toContain('Consider asking: "How is the running going?"');
});
it('omitQuestionPrompts drops both and nothing else', () => {
  const base =
    getCoachingContextForLLM('uid-a', { userMessage: 'I keep putting off my run' }) ?? '';
  const out =
    getCoachingContextForLLM('uid-a', {
      userMessage: 'I keep putting off my run',
      omitQuestionPrompts: true,
    }) ?? '';
  expect(out).not.toMatch(/QUESTIONING, not advising/);
  expect(out).not.toContain('Consider asking');
  expect(out).not.toContain('GOAL CHECK-IN OPPORTUNITY');
  // nothing else removed: base minus the two blocks equals out
  const dropped = base.split('\n').filter((l) => !out.split('\n').includes(l) && l.trim() !== '');
  expect(
    dropped.every(
      (l) =>
        /QUESTIONING|Socratic|GOAL CHECK-IN|Consider asking|days since last update/i.test(l) ||
        SOCRATIC_LINES.has(l)
    )
  ).toBe(true);
  expect(
    out
      .split('\n')
      .filter(Boolean)
      .every((l) => base.includes(l))
  ).toBe(true);
  // SOCRATIC_LINES = new Set(buildSocraticContext('I keep putting off my run')!.split('\n'))
});
```

- [ ] **Step 2: Run it and see it fail** (when heavy runs are allowed)

Run: `pnpm vitest run src/services/coaching/__tests__/coaching-context-omit-questions.test.ts`
Expected: the second test FAILS on the `QUESTIONING` match.

- [ ] **Step 3: Implement the option.** Wrap the two blocks in `if (!options?.omitQuestionPrompts)`.

- [ ] **Step 4: Run it and see it pass.** Same command. Expected: 2 passed.

- [ ] **Step 5: Commit** (`feat(coaching): option to leave question prompts out of the coaching context`)

### Task 2 (P1a, crisis lane): The flag and the one switch in safety-coaching-builders

**Files:**

- Create: `src/config/flags/COACH_REFLECT_FIRST.ts` (generator only)
- Create: `src/services/coaching/call-shape/enabled.ts`
- Create: `src/services/coaching/call-shape/delivery/reply-injections.ts`
- Create: `src/services/coaching/call-shape/index.ts` (re-exports the two functions below)
- Modify: `src/services/coaching/index.ts` (re-export from `./call-shape/index.js`)
- Modify: `src/agents/processors/injection-builders/safety-coaching-builders.ts:243-249` (crisis lane)
- Test: `src/agents/processors/injection-builders/__tests__/coaching-reflect-first-switch.test.ts`

**Interfaces:**

- Consumes: Task 1's `omitQuestionPrompts`.
- Produces:
  - `coachReflectFirstEnabled(env: Env = process.env): boolean` (`flagOn('COACH_REFLECT_FIRST', env)`).
  - `buildCoachingReplyInjections(input: { caller: string; userText: string }): ContextInjection[]`. In P1a it:
    - calls `analyzeForCoaching(input.caller, input.userText, { currentPersona: 'ferni' })` once;
    - pushes `getCoachingContextForLLM(caller, { currentPersona: 'ferni', userMessage: userText, omitQuestionPrompts: true })` as `{ category: 'coaching', priority: 72 }` when it is non-empty;
    - never pushes the `emotional_granularity` line.
  - Import `ContextInjection` from `src/types/context-injection-types.ts` (in `delivery/reply-injections.ts`: `import type { ContextInjection } from '../../../../types/context-injection-types.js';`). Do not import it from `src/agents/processors/types.ts`, as `safety-coaching-builders.ts` does: services (L60) may not import from `agents/` (L100) (the services-layer block in `eslint.config.mjs`), and that file imports `services/index.js` back. `context-injection-types.ts` imports nothing.
- The crisis-file edit is this and nothing else, placed after `caller` is computed:

```ts
if (persona.id === 'ferni' && coachReflectFirstEnabled()) {
  return buildCoachingReplyInjections({ caller, userText });
}
```

- [ ] **Step 1: Create the flag.** Run `pnpm flags:new COACH_REFLECT_FIRST --default off --owner intelligence --kind experiment --issue '#1443'`. Expected: `src/config/flags/COACH_REFLECT_FIRST.ts` is created and the flag-manifest test passes.

- [ ] **Step 2: Write the failing tests.** Mock `services/coaching/index.js` as `coaching-caller-id.test.ts` does. `analyzeForCoaching` returns `{ hasVagueEmotion: true, emotionExpansion: 'frustrated, or let down?' }` and records its calls. `getCoachingContextForLLM` returns `JSON.stringify(options)` so the test can read the options passed.

```ts
// ctx(services, personaId) = the coaching-caller-id.test.ts ctx with persona: { id: personaId }
it("flag off, ferni: today's output, gently-expand line included", async () => {
  const out = await buildLifeCoachingInjections(ctx({ userId: 'uid-1', sessionId: 's1' }, 'ferni'));
  expect(out.map((i) => i.category)).toEqual(['coaching', 'emotional_granularity']);
  expect(out[0].content).not.toContain('omitQuestionPrompts');
});
it('flag on, ferni: owner path, no gently-expand, question prompts omitted, own caller id', async () => {
  const out = await withEnv({ COACH_REFLECT_FIRST: 'on' }, () =>
    buildLifeCoachingInjections(ctx({ userId: 'uid-1', sessionId: 's1' }, 'ferni'))
  );
  expect(out.map((i) => i.category)).toEqual(['coaching']);
  expect(JSON.parse(out[0].content).omitQuestionPrompts).toBe(true);
  expect(analyzeCalls).toEqual([['uid-1', expect.any(String), { currentPersona: 'ferni' }]]);
});
it.each(['maya-santos', 'maya'])('flag on, %s: unchanged from flag off', async (id) => {
  const off = await buildLifeCoachingInjections(ctx({ userId: 'uid-1', sessionId: 's1' }, id));
  const on = await withEnv({ COACH_REFLECT_FIRST: 'on' }, () =>
    buildLifeCoachingInjections(ctx({ userId: 'uid-1', sessionId: 's1' }, id))
  );
  expect(on).toEqual(off);
});
it('flag on, no user id: caller is the session anon id, never "unknown"', async () => {
  /* as coaching-caller-id.test.ts */
});
```

`withEnv` sets `process.env` keys for the callback and restores them. Use the helper the repo's flag tests already use if one exists (search `withEnv`, excluding the sealed eval directories).

- [ ] **Step 3: Run them and see them fail.** Run: `pnpm vitest run src/agents/processors/injection-builders/__tests__/coaching-reflect-first-switch.test.ts`. Expected: the flag-on test FAILS (`emotional_granularity` still present).

- [ ] **Step 4: Implement** `enabled.ts`, `reply-injections.ts`, the re-exports and the 3-line switch.

- [ ] **Step 5: Run them and see them pass.** Run the new file, `coaching-caller-id.test.ts`, the Task 1 file and `src/tests/coaching.test.ts`. Expected: all pass.

- [ ] **Step 6: Wiring proof for the PR body.** Run `grep -rn 'buildCoachingReplyInjections' src`, excluding the sealed eval directories. It must show the caller in `safety-coaching-builders.ts` outside `call-shape/`. Paste the output.

- [ ] **Step 7: Commit** (`feat(coaching): COACH_REFLECT_FIRST hands Ferni coaching turns to the coaching owner`). The PR is labelled crisis lane and hold. The body states the eval proof plan: on dev versus P0, questions per turn does not rise and the stock-line count goes down.

### Task 3 (P1b): Is this a coaching turn?

**Files:**

- Create: `src/services/coaching/call-shape/domain/coaching-turn.ts`
- Test: `src/services/coaching/call-shape/__tests__/coaching-turn.test.ts`

**Interfaces:**

- Produces: `type CoachingAnalysis = ReturnType<typeof analyzeForCoaching>` (exported from `call-shape/index.ts`) and `isCoachingTurn(a: CoachingAnalysis): boolean`. True when any of `hasGoalStatement`, `hasActiveGoals`, `hasActionOpportunity`, `hasObstacle` or `hasVagueEmotion` is true. No model call (design §8b).

- [ ] **Step 1: Failing test.** One row per field (each alone gives true), one all-false row gives false, and `suggestedHandoff: true` alone gives false.
- [ ] **Step 2: Run, see it fail** (module missing).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, see it pass.**
- [ ] **Step 5: Commit** (`feat(coaching): coaching-turn rule from the existing analysis`)

### Task 4 (P1b): The reflect-first policy

**Files:**

- Create: `src/services/coaching/call-shape/domain/reply-policy.ts`
- Modify: `src/services/coaching/call-shape/delivery/reply-injections.ts`
- Test: `src/services/coaching/call-shape/__tests__/reply-policy.test.ts`
- Test: `src/services/coaching/call-shape/__tests__/reply-injections.test.ts`

**Interfaces:**

- Consumes: `isCoachingTurn` (Task 3), `buildCoachingReplyInjections` (Task 2).
- Produces: `REFLECT_FIRST_POLICY: string`. `buildCoachingReplyInjections` also pushes `{ category: 'coaching_policy', content: REFLECT_FIRST_POLICY, priority: 73 }`, only when `isCoachingTurn(analysis)` is true.

The policy wording is the builder's (design §9). It must carry these five instructions from L1-L3, each pinned by a test:

1. Reflect the person's specific words before any question.
2. Ask before offering advice, and give advice straight away when they ask for it.
3. Affirm specific effort, never generic praise.
4. Show understanding through specifics, not stock feelings.
5. Feelings may be asked about and reflected; no diagnosing, no scoring mood aloud, no promise to make them feel better.

- [ ] **Step 1: Failing tests.**

```ts
it('carries the five instructions', () => {
  for (const re of [/reflect/i, /before (offering|giving) advice|ask first/i, /specific (effort|thing)/i, /stock|template/i, /diagnos/i])
    expect(REFLECT_FIRST_POLICY).toMatch(re);
});
it('states no question count or rate (voice owns that)', () => {
  expect(REFLECT_FIRST_POLICY).not.toMatch(/\b(one|1|two|2)\s+questions?\b|questions? per turn|question rate/i);
});
it('has no em dash, ellipsis or stage direction', () => {
  expect(REFLECT_FIRST_POLICY).not.toMatch(/—|…|\.\.\.|\*[^*]+\*/);
});
it('names no stock feeling lines to say', () => {
  expect(REFLECT_FIRST_POLICY).not.toMatch(/"that sounds (so )?hard"/i);
});
// reply-injections.test.ts
it('coaching turn: policy injected once at priority 73', ...);
it('task call (all analysis fields false): no policy injection', ...);
```

- [ ] **Step 2: Run, see them fail.**
- [ ] **Step 3: Implement the policy constant and the gated push.**
- [ ] **Step 4: Run, see them pass.** Also rerun Task 2's switch test. Expected: unchanged, because its mock analysis has `hasVagueEmotion: true`. Update only the expected categories (`['coaching', 'coaching_policy']`).
- [ ] **Step 5: Commit** (`feat(coaching): reflect-first reply policy for Ferni coaching turns`). The PR is normal lane: it touches no crisis-lane file. Check that against `scripts/ci/autonomy-policy.json` before opening. The PR body carries the P1b proof: on dev versus P0, R:Q goes up, the question-end rate goes down, and advice-before-ask does not rise. Closes #1443 once those numbers are in.

### P1c (dependency note, not built now)

Once `COACH_REFLECT_FIRST` is on in prod on the maintainer's yes, a delete-only PR:

- removes the flag-off branch from `safety-coaching-builders.ts`;
- removes `socratic-engine.ts`, the check-in lines, `omitQuestionPrompts` and the flag;
- deletes any other `services/coaching` file that knip shows no longer has an importer.

That PR edits a crisis-lane file, so it takes the crisis lane and the maintainer's per-PR yes. Design §8a allows that when declared. It is declared here.

## Roadmap after wave 1 (each gets its own plan when it is next)

| PR                        | Starts when                                | Notes                                                                                                           |
| ------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| P2 close step (C1-C3)     | P0 numbers in, the commitment work on main | `commitment-invite.ts` + the after-call judge (`commitment-judge.ts`, `judged-commitments.ts`); no crisis files |
| P3 process opener (O1-O2) | after P1b                                  | wording-only on flags already on                                                                                |
| P4 no pursuit (R1, C4)    | may run beside P1                          | rule in the owner's policy, not `call-farewell.ts`                                                              |
| P5-P8                     | in order                                   | P5 texts reach a user only where FOLLOW_THROUGH_JOB is on (the maintainer's own yes)                            |
