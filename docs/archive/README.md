# 📦 Archived Documentation

> **This folder contains documentation for completed features and outdated plans.**

These documents are preserved for historical reference but are no longer actively maintained.

---

## Completed Audits (`completed-audits/`)

Point-in-time audits that have been resolved:

| Document | Completed | Notes |
|----------|-----------|-------|
| `ACCESSIBILITY-AUDIT-2024-12.md` | Dec 2024 | ✅ All 25 dashboards WCAG 2.1 AA compliant |
| `AGENT-TRANSFER-BUGS-GAPS.md` | Dec 2024 | Agent transfer issues resolved |
| `ALEX-CALENDAR-PHASE1-AUDIT.md` | Dec 2024 | Phase 1 complete |
| `APPLE-GOOGLE-DESIGN-CRITIQUE.md` | Dec 2024 | Design review complete |
| `DASHBOARD-AUDIT.md` | Dec 2024 | ✅ All 24 dashboards production ready |
| `E2E-RESPONSE-LATENCY-AUDIT.md` | Dec 2024 | Latency issues resolved |
| `ESSENTIALS-AUDIT-RESULTS.md` | Dec 2024 | Essentials audit complete |
| `FERNI-COMPREHENSIVE-AUDIT-2024-12.md` | Dec 2024 | Full system audit completed |
| `FIRESTORE-COLLECTIONS-AUDIT.md` | Dec 2024 | Collections audit complete |
| `HEALTH-HOME-WELLNESS-AUDIT.md` | Dec 2024 | Health/wellness features complete |
| `INTERNATIONAL-ACCENT-AUDIT.md` | Dec 2024 | Accent support complete |
| `IOS-BETTER-THAN-HUMAN-AUDIT.md` | Dec 2024 | iOS BTH features complete |
| `LANDING-PAGE-AUDIT.md` | Dec 2024 | Landing page review complete |
| `MENU-AUDIT-2024-12.md` | Dec 2024 | Menu system review completed |
| `POPUP-AUDIT-FIRST-TIME-USER.md` | Dec 2024 | First-time user flow complete |
| `PROGRESS-UI-AUDIT.md` | Dec 2024 | Progress UI complete |
| `STATIC-QUESTIONS-AUDIT.md` | Dec 2024 | Static questions complete |
| `UI-COMPLIANCE-AUDIT.md` | Dec 2024 | UI compliance verified |

---

## Completed Plans (`completed-plans/`)

These implementation plans have been fully completed:

| Document | Completed | Notes |
|----------|-----------|-------|
| `ANIMATION-ROADMAP.md` | Dec 2024 | 100% complete - all animation gaps fixed |
| `BETTER-THAN-HUMAN-INTEGRATION-PLAN.md` | Dec 2024 | All 5 EQ capabilities fully integrated and wired |
| `DASHBOARD-SPRINT-PLAN.md` | Dec 2024 | Sprint completed, all dashboards aligned |
| `DEEP-UNDERSTANDING-INTEGRATION.md` | Dec 2024 | All 10 superhuman understanding systems integrated |
| `DOMAIN-BRIDGE-SCALING-PLAN.md` | Dec 2024 | Domain bridge scaling complete |
| `FEATURE-COMPLETION-PLAN.md` | Dec 2024 | Feature completion plan executed |
| `FERNI-EQ-ENHANCEMENTS.md` | Dec 2024 | All Pixar principles implemented (26 emotional states) |
| `HUMAN-FIRST-2FA-INTEGRATION.md` | Dec 2024 | Integration guide, all hooks documented |
| `LIFE-COACH-ENHANCEMENT-PLAN.md` | Dec 2024 | Life coach enhancements complete |
| `MAYA-EXCELLENCE-PLAN.md` | Dec 2024 | Maya persona improvements completed |
| `MAYA-HOLISTIC-IMPROVEMENT.md` | Dec 2024 | Holistic Maya enhancements done |
| `MOBILE-MIGRATION-STATUS.md` | Dec 2024 | Mobile migration complete |
| `OUTREACH-PRODUCTION-PLAN.md` | Dec 2024 | Outreach production ready |
| `PERSONA-EXCELLENCE-PLAN.md` | Dec 2024 | All 6 personas at 100% with 200% capabilities |
| `PRODUCTION-READINESS-PLAN.md` | Dec 2024 | Production readiness achieved |
| `SUPERHUMAN-TRIGGER-INTELLIGENCE-PLAN.md` | Dec 2024 | Trigger intelligence complete |
| `TRUST-SYSTEMS-ROLLOUT.md` | Dec 2024 | All 13 phases complete and in production |
| `UNUSED-IMPORTS-IMPLEMENTATION-PLAN.md` | Dec 2024 | Unused imports cleanup complete |

---

## Completed Refactoring (`completed-refactoring/`)

Refactoring work that has been completed:

| Document | Completed | Notes |
|----------|-----------|-------|
| `context-consolidation-guide.md` | Dec 2024 | Context builder consolidation guide |
| `context-consolidation-status.md` | Dec 2024 | Consolidation status tracking |
| `conversation-humanization-status.md` | Dec 2024 | ✅ Migration complete |
| `improvements-summary.md` | Dec 2024 | Code quality improvements summary |
| `REFACTORING-PLAN.md` | Dec 2024 | Main refactoring plan |
| `VOICE-AGENT-REFACTOR-PLAN.md` | Dec 2024 | Voice agent refactoring complete |
| `voice-agent-refactoring.md` | Dec 2024 | Voice agent refactoring details |

---

## Outdated Status Documents

| Document | Reason for Archive |
|----------|-------------------|
| `DETAILED-FEATURE-TODOS.md` | Superseded by `CURRENT-STATE-SUMMARY.md` |
| `INCOMPLETE-FEATURES.md` | Superseded by `CURRENT-STATE-SUMMARY.md` - many "incomplete" features are actually complete |
| `PROGRESS-2024-12-13.md` | Point-in-time progress snapshot |

---

## Duplicate/Redundant Documents (Dec 20, 2024)

| Document | Reason for Archive | Canonical Source |
|----------|-------------------|------------------|
| `BTH-AUDIT.md` | Duplicate file at root level | `audits/BETTER-THAN-HUMAN-AUDIT.md` |
| `HUMANIZATION.md` | Redundant overview | `features/HUMANIZATION-ROADMAP.md` |
| `API.md` | Auto-generated stub, now outdated | `api/API-DOCUMENTATION.md` |

---

## Retired Architecture, Status Snapshots & Plans (Archived 2026-12)

Frozen snapshots moved out of active `docs/` paths:

- `CURRENT-STATE-SUMMARY.md`, `TECH-DEBT.md`, `DOCUMENTATION-STATE.md` (retired 2024–2026 status reports)
- `GCE-CLEAN-ARCHITECTURE.md`, `BTH-DEPLOYMENT-RUNBOOK.md` (retired GCE / Cloud Functions / `ferni deploy workers` setups)
- `fleet-handoff.md` (dated Oct 2026 fleet queue snapshot; use live GitHub issues instead)
- `FOCUS-EVERYTHING-ELSE.md`, `FOCUS-SOTA-BETTER-THAN-HUMAN.md`, `VOICE-STACK-DIRECTION.md` (superseded by `AGENTS.md` and `docs/decisions/register.md`)
- `VISION-2025-COGNITIVE-EMOTIONAL-EXCELLENCE.md`, `HIGGS-BETTER-THAN-ALL-PLAN.md`, `LFM2-AUDIO-CANDLE-PORT.md` (retired 2024–2025 plans)

---

## Using Archived Docs

If you need to reference historical decisions or implementation details, these documents remain available. However, for current stack truth and active documentation, always refer to:

- **[AGENTS.md](../../AGENTS.md)** - Current stack, shipping rules, and conventions
- **[docs/decisions/register.md](../decisions/register.md)** - Standing product and design decisions
- **[docs/README.md](../README.md)** - Index of living documentation
