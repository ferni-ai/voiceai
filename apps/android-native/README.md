# Ferni for Android (Native Kotlin + Jetpack Compose)

Native Android companion app built alongside the Play TWA bridge (`apps/android-twa`) per
`docs/plans/2026-12-16-mobile-award-winning-plan.md` (#5382).

## Structure

- `domain/CompanionState.kt`: Shared invariants (D1 eyelid caps, D2 zero "AI", D8 warm names + plain
  subtitles), 3-surface spatial policy (`Your World` · `The Room` · `Our Story`), and fail-closed
  `ConversationEndController` matching web (`conversation-continue.ts`) and iOS (`FerniVoice`).
- `ui/FerniTheme.kt`: Zen Cream & Midnight tokens matching `design-system/tokens/colors.json`.
- `ui/FerniAvatar.kt`: Native Compose Window Avatar with Reduce Motion support.
- `MainActivity.kt`: Material 3 3-surface companion shell gated behind `COMPANION_SHELL_ENABLED`
  (off by default).

## Build & Test

```bash
./gradlew testDebugUnitTest assembleDebug
```
