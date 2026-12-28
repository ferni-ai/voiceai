<div align="center">

<img src=".github/assets/ferni-github-banner.svg" alt="Ferni — Making AI human" width="100%" />

<p>
  <a href="https://ferni.ai"><img src="https://img.shields.io/badge/website-ferni.ai-3D5A45?style=flat-square" alt="Website"></a>
  <a href="https://app.ferni.ai"><img src="https://img.shields.io/badge/web%20app-app.ferni.ai-4A6741?style=flat-square" alt="Web App"></a>
  <img src="https://img.shields.io/badge/node-22-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node 22">
  <img src="https://img.shields.io/badge/pnpm-10-F69220?style=flat-square&logo=pnpm&logoColor=white" alt="pnpm 10">
  <img src="https://img.shields.io/badge/iOS-26%20%C2%B7%20Swift%206-141916?style=flat-square&logo=apple&logoColor=white" alt="iOS 26 Swift 6">
  <img src="https://img.shields.io/badge/Android-Kotlin%20%C2%B7%20Compose-1C261F?style=flat-square&logo=android&logoColor=3DDC84" alt="Android Kotlin Compose">
</p>

<p>
  <a href="#architecture">Architecture</a> ·
  <a href="#monorepo-map">Monorepo</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#mobile-apps">Mobile Apps</a> ·
  <a href="#trust-safety--standing-decisions">Trust &amp; Safety</a> ·
  <a href="#where-to-go-next">Docs</a>
</p>

</div>

**Ferni** is a voice-first companion built around one goal: **making AI human**. You talk to Ferni across the web app, native iOS &amp; Apple Watch apps, Android, or by phone. A **LiveKit Cloud** voice agent runs each conversation through a **Cartesia cascade** — **Ink-2 STT → Gemini 3.5 Flash (Vertex) → Cartesia Sonic TTS** — with native function calling, persistent memory, and real-world tools.

- Mission &amp; values: [CORE-PRINCIPLES.md](./CORE-PRINCIPLES.md)
- Verified stack &amp; shipping rules: [AGENTS.md](./AGENTS.md)
- Standing product &amp; design decisions (CI-enforced): [docs/decisions/register.md](./docs/decisions/register.md)
- Generated layer &amp; context map: [ARCHITECTURE.md](./ARCHITECTURE.md)

---

## Architecture

```mermaid
flowchart LR
  subgraph Clients["Clients & Portals"]
    WEB["Web App (app.ferni.ai)"]
    IOS["iOS 26 + Watch + Live Activities"]
    AND["Android (Kotlin/Compose & TWA)"]
    SITE["Websites (ferni.ai · developers · design · marketplace)"]
  end

  subgraph Realtime["LiveKit Cloud Voice Agent (src/agent.ts)"]
    STT["Cartesia Ink-2 STT"] --> LLM["Gemini 3.5 Flash (Vertex)"] --> TTS["Cartesia Sonic TTS"]
    LLM <--> TOOLS["Native Tools & Memory"]
  end

  subgraph Platform["API & Data Plane"]
    API["Cloud Run API Server (john-bogle-ui)"]
    FS[("Firestore (default / ferni-dev)")]
    ASYNC["Async Workers (apps/async/)"]
  end

  WEB & IOS & AND <-->|"WebRTC Audio & Data"| Realtime
  WEB & IOS & AND <-->|"HTTPS / Bearer Auth"| API
  Realtime <--> FS
  API <--> FS
  API --> ASYNC
  SITE -.->|"Firebase Hosting"| WEB
```

---

## Monorepo Map

| Path | What it is | How it ships |
|---|---|---|
| `src/` | LiveKit voice agent (`src/agent.ts`, cascade in `src/agents/model-provider/`) and UI/API server (`src/servers/api/index.ts`) | Agent: LiveKit Cloud via `/deploy-agent` ([docs/runbooks/deploy.md](./docs/runbooks/deploy.md)). API server: Cloud Run `john-bogle-ui` via CI |
| `apps/web/` | Web app (Vite, TypeScript, Living Window Avatar) | Firebase Hosting (`app.ferni.ai`), automatic from `main` |
| `apps/ios-native/` | Native iOS 26 / iPadOS / watchOS app (Swift 6, Metal Alive renderer, Live Activities, App Intents) | XcodeGen + `.github/workflows/build-apps.yml` + `ios-testflight.yml` |
| `apps/android-native/` | Native Android app (Kotlin, Jetpack Compose, LiveKit Android SDK) | Gradle + `.github/workflows/android-native.yml` |
| `apps/android-twa/` | Android Trusted Web Activity wrapper over `app.ferni.ai` | `.github/workflows/android-twa.yml` |
| `apps/website/` | Four Eleventy portals: `ferni-website` (`ferni.ai`), `developers-portal`, `design-system-portal`, `marketplace-portal` | Firebase Hosting (`ferni-landing`, `ferni-developers`, `ferni-design-system`, `ferni-marketplace`) |
| `apps/cli/` | `ferni` CLI for dev, quality ratchets, flags, and ops | Run from the repo (`pnpm tsx apps/cli/...`) |
| `apps/async/` | Background async workers | Cloud Run via `ferni deploy async` ([docs/runbooks/deploy.md](./docs/runbooks/deploy.md)) |
| `design-system/` | Source design tokens (`design-system/tokens/*.json`, Zen Garden &amp; Night Ink) synced via `pnpm tokens:sync` | Synced into web, website portals, and mobile consumers |
| `docker/` &amp; `infra/` | `Dockerfile.agent`, `Dockerfile.ui`, Cloud Scheduler, Cloud Armor, and GCP config | Built by CI / GCP deploy runbooks |
| `scripts/` | Build, CI gates, Firestore dev tools, and live-call voice evals (`scripts/voice-eval/`) | Run locally and in GitHub Actions |

> Legacy folders such as `apps/sonata/` and older files under `docs/` describe retired setups (GCE VM, Gemini Live, OpenAI Realtime). Always verify against [AGENTS.md](./AGENTS.md) and the code.

---

## Quick Start

Requires **Node 22** (`.nvmrc`) and **pnpm 10** (`packageManager` in `package.json`).

```bash
pnpm install                 # pnpm only; wires git hooks in .husky
cp .env.example .env         # fill in the [REQUIRED] keys
pnpm dev                     # voice agent worker (src/agent.ts dev)
pnpm ui-server               # UI/API server on :3002 (second terminal)
pnpm -C apps/web dev         # web app on :3004 (third terminal)
```

Core verification commands before opening a PR:

```bash
pnpm typecheck               # TypeScript check (8 GB heap; never plain tsc)
pnpm vitest run <path>       # targeted tests (pnpm test:unit for full unit suite)
pnpm quality                 # typecheck + lint + format + architecture + builders
pnpm tokens:sync             # regenerate tokens after editing design-system/tokens/*.json
```

---

## Mobile Apps

- **iOS, iPadOS &amp; watchOS** ([apps/ios-native/README.md](./apps/ios-native/README.md)): Swift 6 + SwiftUI shell backed by four SPM packages (`FerniKit`, `FerniVoice`, `FerniDesign`, `FerniLink`), a Metal SDF Alive avatar renderer, `CoreHaptics`, Live Activities, Control Center widget, and Apple Watch companion.
- **Android Native** ([apps/android-native/](./apps/android-native/)): Kotlin + Jetpack Compose + Material 3 with LiveKit WebRTC, ongoing call foreground service, Quick Settings tile, and tactile haptics (`./gradlew testDebugUnitTest assembleDebug`).
- **Android TWA** ([apps/android-twa/README.md](./apps/android-twa/README.md)): Trusted Web Activity shell over `https://app.ferni.ai`.

See [apps/README.md](./apps/README.md) for the full client matrix and platform build commands.

---

## Trust, Safety &amp; Standing Decisions

- **Standing Decisions (`D1`–`D10`)**: Enforced in CI by `src/__tests__/decisions/decision-register.test.ts` — including pure white / warm ivory Luxo lid caps (`D1`), zero `"AI"` labels inside the apps (`D2`), clean spoken text (`D4`), earcon caps (`D5`), off-by-default flags (`D6`), never-silent fallback (`D7`), warm feature names with plain subtitles (`D8`), earned idle quirks (`D9`), and estate-consented legends (`D10`).
- **Security &amp; Privacy**: Never commit or log secrets; read runtime secrets from Secret Manager. Report vulnerabilities privately via [SECURITY.md](./SECURITY.md).

---

## Where to Go Next

- [ONBOARDING.md](./ONBOARDING.md) — First-day setup, local processes, tests, and your first PR.
- [CONTRIBUTING.md](./CONTRIBUTING.md) — Code conventions, architecture layers, and PR workflow.
- [AGENTS.md](./AGENTS.md) — Verified production stack, shipping rules, and hard guardrails.
- [ARCHITECTURE.md](./ARCHITECTURE.md) — Generated layer and context boundary map.
- [docs/README.md](./docs/README.md) — Index of maintained documentation.
- [docs/runbooks/deploy.md](./docs/runbooks/deploy.md) — Deployment and rollback procedures.
- [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) &amp; [SUPPORT.md](./SUPPORT.md) — Community standards and help channels.
