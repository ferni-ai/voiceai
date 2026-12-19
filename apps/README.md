# Ferni Client Apps & Portals

Client applications, web portals, and platform tooling under `apps/`. For repo-wide setup and shipping rules, see [README.md](../README.md) and [AGENTS.md](../AGENTS.md).

## Active Surfaces

| Path | Platform / Surface | Stack | CI / Delivery |
|---|---|---|---|
| `apps/web/` | Web app (`app.ferni.ai`) | Vite, TypeScript, LiveKit Web SDK | `.github/workflows/deploy-firebase.yml` |
| `apps/ios-native/` | iPhone, iPad, Apple Watch &amp; Live Activities | Swift 6, SwiftUI, Metal Alive renderer, XcodeGen, 4 SPM packages | `.github/workflows/build-apps.yml`, `ios-testflight.yml` |
| `apps/android-native/` | Native Android app (`ai.ferni.nativeapp`) | Kotlin, Jetpack Compose, Material 3, LiveKit Android SDK | `.github/workflows/android-native.yml` |
| `apps/android-twa/` | Android Trusted Web Activity (`ai.ferni.app`) | Bubblewrap / Gradle TWA over `app.ferni.ai` | `.github/workflows/android-twa.yml` |
| `apps/website/` | Marketing &amp; docs portals (`ferni.ai`, `developers.`, `design.`, `marketplace.`) | Eleventy + shared design tokens | `deploy-firebase.yml`, `deploy-{developers,design-system-site,marketplace}.yml` |
| `apps/cli/` | Internal `ferni` CLI | TypeScript (`tsx`) | Run from repo root |
| `apps/async/` | Background async workers | TypeScript, Cloud Run | `ferni deploy async` ([docs/runbooks/deploy.md](../docs/runbooks/deploy.md)) |

Additional experimental or supporting folders (`apps/macos-menubar/`, `apps/rust-audio/`, `apps/rust-perf/`, `apps/vscode-extension/`, `apps/figma-plugin/`, `apps/sonata/`) are outside the primary client path — check each folder's own notes before working in them.

---

## Quick Start by Client

### Web App (`apps/web/`)

Node 22 and pnpm 10 from the repo root:

```bash
pnpm install
pnpm -C apps/web dev        # http://localhost:3004
pnpm -C apps/web test       # Vitest unit suite
pnpm -C apps/web build      # production Vite bundle
```

### iOS, iPadOS &amp; watchOS (`apps/ios-native/`)

Requires macOS with the Xcode version pinned in `apps/ios-native/.xcode-version` (iOS 26+ deployment target, Swift 6 strict concurrency) and `xcodegen`.

```bash
cd apps/ios-native
xcodegen generate           # regenerate Ferni.xcodeproj after editing project.yml
xcodebuild test -project Ferni.xcodeproj -scheme Ferni \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro' CODE_SIGNING_ALLOWED=NO
```

See [apps/ios-native/README.md](./ios-native/README.md) and [apps/ios-native/CLAUDE.md](./ios-native/CLAUDE.md) for targets, SPM packages (`FerniKit`, `FerniVoice`, `FerniDesign`, `FerniLink`), `Config/Dogfood.xcconfig`, and TestFlight archive checks.

### Android Native (`apps/android-native/`)

Requires JDK 17 and Android SDK 36:

```bash
cd apps/android-native
./gradlew testDebugUnitTest assembleDebug
./gradlew -PferniCompanionShell=true assembleDebug
./gradlew -PferniAndroidSuperpowers=true assembleDebug
```

### Android TWA (`apps/android-twa/`)

Wraps `https://app.ferni.ai` so web updates ship without a new bundle:

```bash
cd apps/android-twa
./gradlew bundleRelease     # unsigned locally; see apps/android-twa/README.md
```

### Website Portals (`apps/website/`)

See [apps/website/CLAUDE.md](./website/CLAUDE.md) for local dev servers, Playwright verification, Lighthouse budgets, and `pnpm tokens:sync`.

---

## Shared Backend &amp; Design System

- **API &amp; Voice**: Web, iOS, and Android share the Cloud Run UI/API server (`src/servers/api/index.ts`, `/token`, `/health`, `/api/*`) and LiveKit Cloud voice rooms.
- **Design Tokens**: Single source of truth in `design-system/tokens/*.json` (Zen Garden light &amp; Night Ink / Cedar Night dark). After editing tokens, run `pnpm tokens:sync` from the repo root; never hand-edit `*.generated.*` files.
- **Standing Decisions**: Every client enforces [docs/decisions/register.md](../docs/decisions/register.md) (`D1`–`D10`, including zero `"AI"` labels inside the apps).
