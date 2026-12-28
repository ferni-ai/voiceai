# E2E Dev Stack – Local Servers, Emulators, and Health Checks

Run the local web, API, and voice-agent stack against either real dev services or Firebase emulators.

---

## Local Servers

| Server            | Port    | Command                            | Purpose                                       |
| ----------------- | ------- | ---------------------------------- | --------------------------------------------- |
| **UI/API Server** | 3002    | `pnpm ui-server`                   | LiveKit tokens, APIs, engagement routes       |
| **Vite Frontend** | 3004    | `pnpm -C apps/web dev`             | Web app with HMR                              |
| **Voice Agent**   | LiveKit | `LOG_FULL_RESPONSES=true pnpm dev` | Voice agent (connects to dev LiveKit project) |

Start each in a **separate terminal** so logs can be watched individually:

```bash
# Terminal 1: UI/API Server (port 3002)
pnpm ui-server

# Terminal 2: Vite Frontend (port 3004)
pnpm -C apps/web dev

# Terminal 3: Voice Agent (LiveKit worker)
LOG_FULL_RESPONSES=true pnpm dev
```

---

## Signed-In Web E2E Stack (Firebase Emulators + Vite)

For Playwright E2E tests against local Auth and Firestore emulators, use the helper script:

```bash
./scripts/e2e/start-signed-in-stack.sh
```

This script:
1. Starts Auth (port `9099`) and Firestore (port `8080`) emulators with `firebase emulators:start --only auth,firestore:ferni-dev --project=demo-ferni` (always name the database entry so Firestore security rules are loaded).
2. Seeds synthetic test data via `npx tsx scripts/e2e/seed-emulators.ts`.
3. Starts the Vite dev server on `http://localhost:3004` with `VITE_USE_FIREBASE_EMULATORS=true`.

In another terminal, run Playwright tests from `apps/web`:

```bash
pnpm -C apps/web test:e2e
```

---

## Health Checks

```bash
# UI/API server
curl -s http://localhost:3002/health

# Vite frontend (HTML response)
curl -s http://localhost:3004/ | head -c 100
```

When run locally (`pnpm dev`), the voice agent connects to LiveKit and serves a health endpoint on port `8080` (or `$PORT`): `curl http://localhost:8080/health`. Deployed on LiveKit Cloud it exposes no agent HTTP port; check logs with `pnpm ops:logs`.

---

## Environment

1. Copy `.env.example` to `.env`.
2. Set the required keys (at minimum `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` for the **dev** LiveKit project, plus `GOOGLE_API_KEY` / Vertex credentials and `CARTESIA_API_KEY`).

See [environment-variables.md](../guides/environment-variables.md).

---

## Standalone Firestore Emulator (With Security Rules)

Per [AGENTS.md](../../AGENTS.md), `firebase.json` defines one `firestore` entry per database. Always name the database entry (`firestore:ferni-dev`) so the emulator loads `firestore.rules` — plain `--only firestore` starts with no security rules!

```bash
# 1. Start Firestore emulator with rules loaded
firebase emulators:start --only firestore:ferni-dev

# 2. Export emulator host and run emulator tests
export FIRESTORE_EMULATOR_HOST=localhost:8080
pnpm vitest run --config vitest.config.emulator.ts
```

Port `8080` is the default Firestore emulator port; confirm in `firebase.json` if different.

---

## Stop All Servers

Press `Ctrl+C` in each terminal, or run:

```bash
pnpm ferni dev stop
```
