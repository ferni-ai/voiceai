# Ferni Web App (`apps/web/`)

The live web companion served at [app.ferni.ai](https://app.ferni.ai), built with TypeScript, Vite, LiveKit WebRTC, and shared Ferni design tokens.

For contributor rules and architecture boundaries, see [apps/web/CLAUDE.md](./CLAUDE.md), [AGENTS.md](../../AGENTS.md), and [docs/decisions/register.md](../../docs/decisions/register.md).

## Layout

```text
apps/web/
├── index.html          # App shell, first-paint gate, and voice room surface
├── src/
│   ├── index.ts        # Main application entry point
│   ├── config/         # Feature flags (off by default), personas, API URLs
│   ├── state/          # Observable client state stores
│   ├── services/       # LiveKit connection, audio, sound director, auth, Spotify
│   ├── ui/             # Modular UI surfaces (*.ui.ts, avatar, memory, hub, overlays)
│   ├── i18n/locales/   # Localized strings (CI-enforced D2 no-"AI" rule)
│   └── utils/          # Logger (apps/web/src/utils/logger.ts) and helpers
├── public/             # Static assets, earcons, generated design tokens
├── scripts/            # AASA, assetlinks.json, and build helpers
└── tests/              # Vitest unit/UI tests and Playwright E2E specs
```

## Development

Requires **Node 22** (`.nvmrc`) and **pnpm 10** from the monorepo root.

```bash
pnpm install                       # from repo root (pnpm only)
pnpm ui-server                     # API server on :3002 (src/servers/api/index.ts)
pnpm -C apps/web dev               # Vite dev server on :3004
```

### Verification

```bash
pnpm typecheck                     # monorepo TypeScript check (8 GB heap)
pnpm -C apps/web test              # Vitest unit & UI tests
pnpm -C apps/web build             # production bundle
pnpm tokens:sync                   # regenerate tokens after editing design-system/tokens/*.json
```

## Dev Panel

Use the Dev Panel to test persona handoffs, avatar expressions, relationship stages, weather/atmosphere states, and voice modes locally.

| Environment | Access |
|---|---|
| **Development** | `?dev` query parameter or `Cmd/Ctrl+Shift+D` |
| **Production** | `?dev=<VITE_DEV_PANEL_KEY>` (not persisted; omitted builds disable the panel) |

Set `VITE_DEV_PANEL_AUTO=true` in local `.env` to unlock `Cmd/Ctrl+Shift+D` automatically. Client dev overrides only affect dev voice agents running with `ALLOW_CLIENT_DEV_MODE=true`.

## Backend &amp; Deployment

- **API Server**: Talks to Cloud Run `john-bogle-ui` (`src/servers/api/index.ts`) for LiveKit tokens (`/token`), memory, consent, and pending approvals.
- **Realtime Voice**: Connects directly to LiveKit Cloud rooms (Cartesia Ink-2 STT → Gemini 3.5 Flash → Cartesia Sonic TTS).
- **Hosting**: Deployed automatically to Firebase Hosting (`app.ferni.ai` and `ferni-prod.web.app`) from `main` by `.github/workflows/deploy-firebase.yml`, gated by frontend smoke checks.
