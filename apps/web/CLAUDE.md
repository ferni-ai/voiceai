# Web App (`apps/web/`)

> Vendor-neutral guidance for all coding agents. Repo-wide stack, shipping rules, and CI-enforced product decisions live in [AGENTS.md](../../AGENTS.md), [CORE-PRINCIPLES.md](../../CORE-PRINCIPLES.md), and [docs/decisions/register.md](../../docs/decisions/register.md).

## Role & Deploy Surface

Vite + TypeScript web client for Ferni. Deploys automatically to Firebase Hosting on merge to `main`, so new UI ships behind a flag that defaults to off and leaves flag-off behavior unchanged.

## Directory Map

| Path | Responsibility |
| --- | --- |
| `src/app/` | App bootstrap, panel methods, data-channel message routing (`data-message-handlers.ts`), brand hooks |
| `src/eq/` | Emotional intelligence system (`capabilities/`, `bridge/humanization-bridge.ts`, `state/`) |
| `src/components/base/` | `BaseComponent`, `Modal`, `Panel` (lifecycle, listener cleanup, HMR orphan cleanup) |
| `src/services/` | API clients, `sound-director.ts`, `music-state-manager.ts`, `music-audio.controller.ts` |
| `src/state/`, `src/types/`, `src/utils/` | App state, `Result` types, branded IDs, Zod schemas, `api.ts`, `guards.ts`, `logger.ts` |
| `src/ui/` | UI views and controllers (see [src/ui/CLAUDE.md](./src/ui/CLAUDE.md) for UI-specific rules) |
| `src/styles/inline-styles.css` | Single `:root` z-index scale and core styles |
| `tests/` | Vitest unit/UI guards (`z-index-scale.test.ts`, `audit-ui-rules.test.ts`, avatar/decision tests) |

## Non-Inferable Invariants & Gotchas

1. **Design tokens only (blocking):** Use `var(--color-*)`, `var(--space-*)`, `var(--duration-*)`, and `var(--radius-*)`. Hardcoded colors/durations/shadows fail token checks. Edit `design-system/tokens/*.json` and run `pnpm tokens:sync`; never edit `*.generated.*`.
2. **Z-index scale (`tests/z-index-scale.test.ts`):** Defined once on `:root` in `src/styles/inline-styles.css`. Always write `z-index: var(--z-*)` with **no fallback**. Never redefine the scale or use numeric `z-index` ≥ 100 in `src/ui/` TS files.
3. **UI audit (`scripts/audit-ui.js`, `MAX_UI_AUDIT_ERRORS = 0`):** CI fails on any `<img>` without `alt` (`alt=""` for decorative) or any empty `.catch(() => {})`. Log errors via `apps/web/src/utils/logger.ts` (never `console.*`). When changing an audit rule, add flagged + passing cases to `tests/audit-ui-rules.test.ts`.
4. **Accessibility & motion:** No emojis in UI (use SVG icons). Minimum 44px touch targets. Every `:hover` style requires `:focus-visible`. Animations must respect `@media (prefers-reduced-motion: reduce)`. Verify dark mode, 360px width, and large text.
5. **Standing product decisions (`docs/decisions/register.md`):**
   - **D1:** The avatar caps are cutouts in the page colour (`--color-background-primary`), with no rim and no per-theme fill, never the face colour (`tests/ui/avatar-motion/lid-colour.test.ts`).
   - **D2:** No `"AI"` in user-facing labels or `src/i18n/locales/*.json`.
   - **D5:** At most 4 earcons per call (`MAX_EARCONS_PER_CALL = 4` in `src/services/sound-director.ts`).
   - **D8:** Keep warm feature names paired with plain subtitles.
6. **`apiGet` / `apiPost` / `apiDelete` return a wrapper (`src/utils/api.ts`):** Always check `response.ok && response.data` and return `response.data`, never the wrapper object.
7. **Types & guards:** Use named results (`src/types/results.ts`, `src/types/result.ts` — no inline `{ success: boolean }`), branded IDs (`src/types/branded.ts`), Zod schemas at boundaries (`src/types/schemas.ts`), and `assertNever` / `invariant` (`src/utils/guards.ts`).
8. **Music state (`services/music-state-manager.ts`):** Single source of truth mirroring backend `DJController`. **No optimistic updates** on controls — wait for backend `music_state` events.
9. **Dev panel:** `?dev` or `Cmd/Ctrl+Shift+D` locally; in prod requires `?dev=<VITE_DEV_PANEL_KEY>` (disabled if unset).
10. **File size:** Keep `.ts` files ≤500 lines.

## Commands

```bash
pnpm -C apps/web dev                  # Vite dev server on :3004
pnpm test:frontend                    # Vitest suite for apps/web
pnpm -C apps/web typecheck            # TypeScript check
pnpm -C apps/web lint:tokens          # Design token check
pnpm -C apps/web audit:ui             # UI accessibility & catch-block audit
pnpm -C apps/web test:e2e             # Playwright E2E (see docs/testing/E2E-DEV-STACK.md)
```
