# Ferni Mobile Award-Winning E2E Plan

**Date:** 2026-12-16
**Tracker:** #5383
**Decisions locked (Seth, 2026-12-16):**
1. **Android strategy:** Dual-track — polish `apps/android-twa` (#2295) as the short-term Play bridge, and build a true native Kotlin/Compose Android app (`apps/android-native`, #5382) for full platform superpowers.
2. **Starting wave:** Wave 0 — close TestFlight blocker (#2868), clean App Review privacy/entitlement landmines (#5377), and establish real-device verification before wiring Waves 1–4.
3. **Cadence:** Small, verified, flag-off PRs (≤ ~400 reviewable lines, one issue per PR, independent verifier pass on exact head).

---

## 1. Ground-Truth Baseline (Verified 2026-12-16)

### iOS (`apps/ios-native/`)
- **Strengths:** Swift 6 strict concurrency, iOS 26 Liquid Glass, pre-warmed 120Hz ProMotion Metal `AliveRenderer`, `LiveCommunicationKit`, Lock Screen & Dynamic Island Live Activity (`FerniLive`), Control Center `TalkControl`, Home/StandBy `FerniHomeWidget`, Apple Watch companion remote (`FerniWatch`), CoreSpotlight teammate indexing, Face ID `MemoryLock`, iOS 26 Apple Intelligence (`FoundationModels`) `NoteSearch`, plus AirPods 6-DoF head motion in flight (PR #5331).
- **Gaps vs. `apps/web`:** iPhone is currently a single-screen voice caller (`HomeView` + Settings/Team/Memory + post-call `Remember`/`NextSteps`), missing ~85% of live companion surfaces (`Your Day`, `Ferni's On It`, `Keepsakes`, `The Sanctuary`, `The Chronicle`, `Our Story`, `Your People`, `What's Ahead`, `Ferni Care`, `Conversation History`, `Trust & Wellbeing`, `Voice Games`, in-call `Action Confirmation` & `Now Playing`, Universal Links `/p/:id`, `/a/:id`, `/connect`).
- **Unwired / Orphaned / Blockers:**
  - `#2868` (`blocks-testflight`): failed `AppModel.signOut()` silently clears push opt-in/consent/memory; missing tests for `SystemCallAudio.activate(systemOwned:)`, `PushStore` retry, failed `deleteAccount()`, `ReplyReport` full keys, `CallActivityState` words, and `umask 077` in `scripts/testflight.sh`.
  - `#5377`: 6 unused privacy usage strings in `App/Info.plist` and premature `healthkit` / `carplay-voice-based-conversation` entitlements in `App/Ferni.entitlements`.
  - `#5378`: `DoneReportsCardView.swift` & `KeepsakeArtifactsView.swift` have zero callers and are missing from `Ferni.xcodeproj`.
  - `#5379`: `App/Sensors/*` (6 bridges), `EmotionalHapticsGate`, `ShareExtension/`, `ActionButtonVoiceMemoIntent`, `Watch/StandaloneVoiceCapture.swift`, and `LIVEKIT_VISION_TRACK` have zero runtime callers/wiring.
  - `FERNI_PUSH` is compiled out (`#1991`); `Localizable.xcstrings` is excluded; iPad UI audit is non-gating; 11/12 real-hardware checks in `docs/ios/device-test-results.md` are still `NOT RUN`.

### Android (`apps/android-twa/`)
- Strictly a 3-file Bubblewrap Java TWA wrapping `https://app.ferni.ai` (`ai.ferni.app`), with zero Kotlin/Compose, zero tests, empty shortcuts, empty Digital Asset Links fingerprints, and 14.1s measured LCP on mid-tier Android (#2295).
- A TWA cannot delegate `RECORD_AUDIO` or access Telecom `ConnectionService`, Health Connect, CalendarContract, ContactsContract, GeofencingClient, Spatial Audio, Glance Widgets, Quick Settings Tiles, Share Sheet ingestion, Android Auto, Wear OS, or Gemini Nano.

### Backend Readiness
- Cloud Run (`john-bogle-ui`) already exposes almost all needed endpoints (`/api/home`, `/api/on-it`, `/api/keepsakes`, `/api/sanctuary`, `/api/journal/*`, `/api/your-story/full`, `/api/wellbeing/*`, `/api/trust/*`, `/api/contacts/*`, `/api/calendar/*`, `/api/outreach/*`, `/api/pending-actions/*`, `/api/answer-cards/*`, `/api/apple-health/*`, `/api/me/focus`, `/api/push/*`, `/api/export/*`, `/api/sponsored-identities`).

---

## 2. Architecture: The 3-Surface Spatial Companion

Both `apps/ios-native` (Liquid Glass tab bar / iPad sidebar) and `apps/android-native` (Material 3 Expressive floating bar / adaptive rail) share one calm, feature-dense spatial model respecting all standing decisions in `docs/decisions/register.md` (D1 white/ivory lids, D2 no "AI" labels, D4 clean speech, D5 ≤ 4 earcons/call, D8 warm names + plain subtitles, D9 earned idle cues):

1. **The Room (Center / Launch & Active Call):** Live 120Hz Alive Ferni + circadian room light + max-2 contextual cards at rest (*Ferni's On It*, *Note*, post-call *Remember* / *Next Steps* / *Keepsake*) + Team Peek row. Starting a call morphs the same room with Live Captions v2, Push-to-Show Camera, Biometric Action Confirmation, Now Playing music bar, Voice Games, and 2am Porch Light mode.
2. **Your World (Today):** **Your Day** Hub (Promises, Reminders, Open Threads, *What's Ahead* calendar, *Ferni's On It*), **The Sanctuary** (guided practices + eyes-closed tactile breathing guide), **The Chronicle** (native voice & text journal + Keepsakes & monthly letters), **Your People** (relationship cards, nudges, important dates, gifts, native Call/SMS/FaceTime, Family Callers), and **What I Do For You** (Ferni Care routines & outreach schedule).
3. **Our Story (Depth):** **Our Story** native charts (Swift Charts / Compose Canvas: energy wave, mood calendar, emotional arcs, wellbeing, *Your Year with Ferni*), **What Ferni Remembers** (biometric-locked vault, `/api/memories/known` inline Correct/Forget + provenance, *Memory Lane*, on-device semantic search), **Conversation History** (tap to continue in voice), **Your Team** (all 6 teammates + Legends), and **Settings & Connected Life** (Personalize, Zen/Midnight, 11 locales, per-feed native sensor consents, GDPR Export & Delete, StoreKit 2 / Play Billing).

---

## 3. Ten Platform-Only Mobile Superpowers

1. **Embodied Tactile & Head-Motion Presence:** Emotional CoreHaptics / `VibrationEffect.Composition` (warmth swell, grounding breath, earned win), AirPods 6-DoF head gestures (PR #5331), 3D Spatial Audio for persona handoffs, and local speech ducking (`IOS_LOCAL_DUCK`).
2. **Sub-Second Pocket Entry:** Action Button hold-to-whisper (`ActionButtonVoiceMemoIntent`), Control Center / Quick Settings Tile, interactive Home & StandBy / Glance Widgets, Siri App Intents / Android App Actions.
3. **Push-to-Show Live Vision (`LIVEKIT_VISION_TRACK`):** Ephemeral hold-to-show camera track mid-call; instant release cuts video with zero photo/video storage.
4. **Privacy-First On-Device Context Fabric:** Per-feed consent sheets, on-device reduction only — HealthKit / Health Connect (35-day daily totals -> W7, full disconnect purge), ephemeral EventKit / CalendarContract (call-only, zero storage), hashed Contacts (SHA-256 URIs only), named-place Geofences (`home`/`work`/`gym` -> W11 `/api/me/arrival`), and iOS Focus Filter / Android DND -> `/api/me/focus` (per `docs/plans/2026-10-31-persona-world-models-and-ios-context.md`).
5. **Real Ringing & Actionable Lock-Screen Push:** `FERNI_PUSH` + APNs + NSE HMAC filtering / FCM + inline actions (`Talk now`, `Snooze`, `Approve`/`Decline`), plus opt-in CallKit+PushKit / Android Telecom `ConnectionService` incoming check-in calls.
6. **System Share Sheet ("Save to Ferni"):** Native `FerniShareExtension` / Android `ACTION_SEND` ingesting tainted captures (URLs, text, images, voice memos) into Chronicle or instant voice discussion.
7. **Biometric-Armed Universal Links:** `/p/:id` (Face ID / BiometricPrompt action approval), `/a/:id` (native Answer Card), `/connect` (`ASWebAuthenticationSession` / Custom Tabs OAuth), `/grow/:code`.
8. **Wrist & Car Ambient Presence:** Apple Watch standalone LTE voice memo capture & background upload + Smart Stack; CarPlay (`CPTemplateApplicationScene`) once entitled; Wear OS & Android Auto.
9. **StandBy Bedside & Live Activities:** Dynamic Island live call controls + StandBy 2am Porch Light breathing widget; Android 16 Live Updates / `CallStyle` persistent notification.
10. **Offline-First Encrypted Vault & On-Device Intelligence:** SwiftData / encrypted Room cache for Chronicle, Memories, Keepsakes, History, Promises, and offline voice memo queue; Apple Intelligence (`FoundationModels`) / Android AICore (Gemini Nano) local search & sensitive title masking.

---

## 4. Phased Waves & Tracked Issues

| Wave | Focus | Tracked Issues |
|---|---|---|
| **Wave 0** | Unblock TestFlight (`#2868`), clean App Review privacy/entitlement landmines (`#5377`), verify green `main` CI (`#5124` closed), land AirPods 6-DoF (PR `#5331`), make iPad UI audit gating, complete hardware checklist | #2868, #5377, #5124 (closed) |
| **Wave 1** | Wire already-built iOS code: `DoneReportsCardView` + `KeepsakeArtifactsView` + XcodeGen (`#5378`), Emotional CoreHaptics + `ShareExtension` + `ActionButtonVoiceMemoIntent` (`#5379`), `conversation_continue` (`#2463`), Connect chip (`#3331`), `FERNI_PUSH` (`#1991`) | #5378, #5379, #2463, #3331 |
| **Wave 2** | 3-Surface native iOS companion (`Your World` · `The Room` · `Our Story`) achieving E2E web parity+ behind off-by-default flags | #5380 |
| **Wave 3** | Platform-only iOS superpowers: Push-to-Show Camera Vision, HealthKit W7, Ephemeral EventKit, Hashed Contacts, Named-Place Geofences, Focus Filters, CallKit/PushKit, Spatial Audio, Watch LTE, CarPlay | #5381 |
| **Wave 4** | Dual-track Android: polish `apps/android-twa` bridge (`#2295`) and build `apps/android-native` (Kotlin + Jetpack Compose + Material 3 Expressive + LiveKit + Health Connect + Telecom + Glance + Auto + Wear OS) | #2295, #5382 |

---

## 5. Award-Jury Quality Gates

- **Performance:** Cold launch `< 400ms` to live Alive Ferni; `120fps` speaking; nominal thermal state across 10-minute calls.
- **Accessibility:** Zero automated audit errors on iPhone & iPad (both gating), Dynamic Type up to AX5 / 200%, full VoiceOver / TalkBack semantics, Reduce Motion parity, WCAG AA contrast (`≥ 4.5:1`) in Zen & Midnight.
- **Standing Decisions:** CI-enforced D1, D2, D5, D8, D9.
- **Real-Device Proof:** All 12 steps of `docs/ios/device-test-checklist.md` verified on hardware before external release.
