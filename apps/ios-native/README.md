# Ferni for iPhone, iPad &amp; Apple Watch

Native Swift 6 / SwiftUI app (`com.sethdford.ferni`, iOS 26+ deployment target) powered by LiveKit WebRTC, a Metal SDF ray-marched Alive avatar renderer, `CoreHaptics`, Live Activities, and an Apple Watch companion.

See [CLAUDE.md](./CLAUDE.md) for detailed architecture rules, archive checks, and coding constraints.

## Targets &amp; Packages

- **App targets (`project.yml`)**: `Ferni` (iPhone/iPad), `FerniLive` (Live Activity, Dynamic Island, Control Center &amp; Home widgets), `FerniNotificationService`, `FerniWatch`, and `FerniWatchWidgets`.
- **Swift Packages (`Packages/`)**:
  - `FerniKit` — configuration, Firebase auth, server API client, memory, push, and feature flags.
  - `FerniVoice` — `CallSession`, `LiveCommunicationKit`, audio session &amp; ducking, and agent signals.
  - `FerniDesign` — design tokens, Metal `AliveShader` / `AliveRig`, `CoreHapticsPlayer`, and `EmotionalHapticsGate`.
  - `FerniLink` — `WatchConnectivity` state and commands shared with watchOS.

## Build &amp; Test

```bash
cd apps/ios-native
xcodegen generate           # regenerate Ferni.xcodeproj after editing project.yml
xcodebuild test -project Ferni.xcodeproj -scheme Ferni \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro' CODE_SIGNING_ALLOWED=NO
```

- **CI**: `.github/workflows/build-apps.yml` runs unit tests and iPhone/iPad accessibility audits on every PR touching `apps/ios-native/`.
- **Dogfood builds**: `Config/Dogfood.xcconfig` opts into internal TestFlight preview flags while keeping default 1.0 builds flag-off.
- **TestFlight**: `.github/workflows/ios-testflight.yml` runs `scripts/testflight.sh` and `scripts/check-archive.sh` from `main`.
