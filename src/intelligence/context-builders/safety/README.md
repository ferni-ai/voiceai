# Safety Context Builders

> **P0 Priority — Honesty & Action Grounding**

This folder holds live safety context builders imported directly by the turn processor (`src/agents/processors/turn-processor/context-injections.ts`).

| Builder | Priority | Purpose |
|---------|----------|---------|
| `honesty-guardrail.ts` | P0 | Detects questions about actions/capabilities and injects honest execution history |

## Single Owner for Crisis & Safety

All crisis detection, helpline resources, and safety holds are owned by [`src/services/safety/`](../../../services/safety/CLAUDE.md) (`L3:judgment`). Legacy self-registering files (`crisis.ts`, `principal-alignment.ts`, `wellbeing-context.ts`) had zero runtime callers and were removed in `#5958`.
