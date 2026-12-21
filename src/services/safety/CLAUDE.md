# Safety & Guardrails Context (`L3:judgment`)

Single-owner bounded context for crisis detection, helpline resources, safety holds, and relational guardrails.

- **Capability ownership:** `crisis-risk` (`apps/cli/src/commands/quality/decisions.ts`, `#3535`). Callers outside this folder import from [`index.ts`](./index.ts), never internal files.
- **Plan:** [`docs/plans/2026-12-21-crisis-and-guardrails-architecture.md`](../../../docs/plans/2026-12-21-crisis-and-guardrails-architecture.md) (extending `2026-11-05-crisis-centralize.md`).
- **Target hexagonal layout:**
  - `domain/` (`L3:judgment`): pure rules, C-SSRS triage tiers, canonical patterns, verified `CRISIS_RESOURCES`, Stanley-Brown warm-presence rules, reality-grounding and relational guardrail rules. Zero I/O, zero vendor SDKs, zero `process.env` reads.
  - `ports/` (`L3:judgment`): interfaces for semantic classifiers, event persistence, quiet holds, and prosody signals.
  - `kernel/` (`L3:judgment`): unified `readTurn`, `decide`, and `arbitrateGuardrails` shared across voice, web chat, SMS, outbound calls, live vision, and ActionGate.
  - `delivery/` (`L3:judgment`): `D4`-clean spoken scripts (no em dashes, ellipses, or stage directions), `D2`/`D3`-compliant guidance blocks, canonical `crisis_detected` signal, and unified suppression mask (`D9`).
  - `adapters/` (`L1`): the only layer inside this subsystem that imports Firestore or model SDKs.

## Rules for changes here

1. **Crisis lane:** Every edit here requires owner review (`scripts/ci/autonomy-policy.json` + `.github/CODEOWNERS`) and must keep `Crisis Sweep Verdict`, `crisis-all-flags-never-lower.test.ts`, `crisis-paths-complete.test.ts`, `crisis-symbols.test.ts`, and `crisis-readers-ratchet` green.
2. **Never lower a crisis read:** No flag, refactor, or fallback may drop a crisis detection, severity tier, or 988/911 resource.
3. **Zero PII in stored crisis records:** Persist IDs, enums, and timestamps only; never caller quotes.
4. **No new crisis regexes or 988/911/hotline literals outside `src/services/safety/`:** Reuse exported helpers from `index.ts`.
5. **500-line ratchet:** Do not grow files over 500 lines; decompose via pure-move PRs before refactoring.
