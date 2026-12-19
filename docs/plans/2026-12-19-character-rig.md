# One authored Ferni rig, driven by what Ferni means

Date: 2026-12-19. Issue: #5574 (move 10 of #5565). Plan only.

## Goal

Ferni's face should move because of what he means, not because sound is
coming out. One rig, one set of inputs, used by the web app and (through the
same contract) the iOS renderer:

| Meaning signal | Source today | Rig input |
|---|---|---|
| The emotion Ferni chose for this reply | Agent picks one emotion per reply (`src/speech/tts-gateway/director/emotion.ts`) and, with `AVATAR_REPLY_TONE=on`, sends `reply_tone { emotion, speed }` (`src/speech/tts-gateway/reply-tone-signal.ts`); web maps it to a resting face (`apps/web/src/app/reply-tone.ts`) | `emotion` (enum of the stable emotions), `speed` |
| The user finished speaking | Web infers turns from `lk.agent.state` and active speaker (`apps/web/src/ui/avatar-motion/turn-driver.ts`); no STT end-of-utterance message reaches the client | `heardYou` trigger (new message, below) |
| A backchannel moment ("mm", a laugh) | `humanization_signal` read by `apps/web/src/app/backchannel-signal.ts` → `listen-nods.ts` (`AVATAR_LISTEN_SIGNALS` on the agent) | `backchannel` trigger + kind |
| What he is saying, sound by sound | Nothing: lids open with RMS volume only (`apps/web/src/ui/avatar-motion/lid-blend.ts`, `speech-beats.ts`) | `viseme` (small integer) |
| Time of day | Porch light: warm halo 23:00 to 04:59 caller time (`apps/web/src/ui/porch-light.ui.ts`, agent `PORCH_LIGHT`) | `hourLocal` (0 to 23) |
| Safety | Crisis face hold (`apps/web/src/ui/face/crisis-face-hold.ts`) | `safetyHold` (wins over everything) |

The character stays Ferni's own: the orb with eyes, where "emotion provides
shape, speech provides opening" (lid-blend.ts). No human mouth is added and
nothing is modelled on an existing character. Visemes drive the lid aperture
and dome shape (closed, open, round, wide), not lips.

## What exists (and is mostly flag-off)

- Web avatar: SVG orb and eyes, CSS + WAAPI + GSAP (`gsap ^3.15` in
  `apps/web/package.json`). `apps/web/src/ui/avatar-*`, `ui/avatar-soul/`,
  `ui/avatar-motion/` (blink, gaze, spring body, speech beats, turn gestures),
  `ui/face/` (face engine, poses, renderer).
- One writer and one gate, both off by default: `ui/face/face-engine.ts`
  (plan `docs/plans/2026-10-12-face-engine.md`) and
  `app/expression-arbiter.ts` (priority safety > reply tone > reaction >
  ambient, 1200 ms dwell). Switches in `apps/web/src/config/motion-flags.ts`
  (`VITE_*` build value or a localStorage override).
- Avatar lab at `/avatar-lab` (`docs/plans/2026-11-23-avatar-soul-lab.md`):
  the place to measure.
- iOS: Metal `AliveRenderer` (one full-screen triangle, uniforms as fragment
  bytes) in `apps/ios-native/Packages/FerniDesign/Sources/FerniDesign/Alive/`.
- Agent already asks Cartesia for word timestamps (`add_timestamps`,
  `src/speech/tts-gateway/providers/cartesia-socket.ts`) and shifts them onto
  the reply's playback clock (`src/speech/tts-gateway/word-timings.ts`). The
  caption use of that is behind `TTS_ALIGNED_TRANSCRIPT`, marked "do not
  enable until the #3200 fix is verified".

The gap: most switches have never been on together, there is no single rig
contract, and nothing carries phoneme timing or end of utterance to the face.

## Does Cartesia give timing usable for visemes?

Yes, on paper. Cartesia's TTS WebSocket API (version 2026-03-01) documents:

- `add_timestamps`: word-level timestamps, returned as `type: "timestamps"`
  with `word_timestamps { words[], start[], end[] }`, seconds.
- `add_phoneme_timestamps`: phoneme-level, returned as
  `type: "phoneme_timestamps"` with `phoneme_timestamps { phonemes[], start[],
  end[] }`, seconds.
- `use_normalized_timestamps`: timestamps on normalized vs original text.

Not documented: which phoneme alphabet is used, and which Sonic models or
languages support phoneme timestamps. So PR 3 starts with a dev check against
the real API: does our model return them, what symbols, how far ahead of the
audio do they arrive. If they don't arrive, the fallback is word timings plus a
rule-based letter-to-viseme guess per word (cheap, worse), and RMS stays the
final fallback. Sources: docs.cartesia.ai/2026-03-01/api-reference/tts/websocket
and the "tts sse with phoneme timestamps" example.

## Rendering options

All three run on the user's device, so the per-minute cost is about $0 for
each: no server render, no per-minute vendor fee. The only server cost is a
few hundred bytes a second of data messages (visemes), which rides the
existing LiveKit data channel.

| | Current SVG stack (CSS/WAAPI/GSAP) | Rive state machine | WebGPU (custom shader) |
|---|---|---|---|
| Per-minute cost | ~$0 | ~$0 (runtime is free, open source; the editor is a seat licence, not usage) | ~$0 |
| Added bundle | 0 (already shipped) | `@rive-app/canvas-lite` 222 KB brotli (707 KB raw), `canvas` 567 KB, `webgl2` 648 KB (Rive runtime-sizes page), plus the `.riv` file (tens of KB for a simple rig, to measure). Lazy-load after first paint. | Small code, but needs a WebGL2 fallback for devices without WebGPU; two renderers to keep |
| FPS on mid-tier Android | Risky: path morphs and many layered transforms run on the main thread; jank shows during speech and when the arbiter changes faces. To measure. | Rive renders in its own WASM loop on a canvas; a two-element rig should hold 60 fps. To measure, same device, same scene. | Highest ceiling, but WebGPU on Android Chrome depends on OS version and GPU; many mid-tier phones fall back |
| Authoring | Code-authored paths and timings; a designer can't change the face without a PR | Designer-authored in the Rive editor; inputs (numbers, booleans, triggers) map one-to-one to the rig inputs above; blend states and layers for emotion x speaking x time | Shader code only; nobody can author expression by hand |
| Fit with iOS | Separate | Rive has an iOS runtime, but iOS already has `AliveRenderer`; keep Metal and share only the contract | Closest to Metal's model |

### Recommendation

Rive for the authored rig on the web, behind a switch, with the current SVG
face kept as the fallback (reduced motion, Rive load failure, low-end device),
and one shared TypeScript rig contract that also feeds the SVG face engine and
(as uniforms) iOS `AliveRenderer`. Do the contract and the meaning signals
first on the existing SVG stack: they are worth having whatever renders, and
they make the Rive decision a measured swap instead of a rewrite. If the Rive
spike misses the budget below, keep SVG and spend the effort on the face engine.

Not WebGPU: no authoring story and patchy Android support, for a face that
needs few pixels.

## PR plan (each under ~400 reviewable lines, each behind an off switch)

Web switches go in `apps/web/src/config/motion-flags.ts` (the only reader);
agent flags via `pnpm flags:new ... --issue '#5574'`.

1. **Rig contract and meaning mapper** (web). New `apps/web/src/ui/rig/`:
   `rig-inputs.ts` (the input type above, pure), `meaning-to-rig.ts` (reply
   tone, turn, backchannel, porch light, crisis hold → inputs, through the
   expression arbiter's priority). Switch `characterRig` (`VITE_CHARACTER_RIG`).
   Drives the existing face engine. Proof: unit tests for each mapping and that
   `safetyHold` beats every other input; off = no DOM change (snapshot).
2. **End of utterance to the face** (agent + web). Agent flag
   `AVATAR_TURN_END_SIGNAL`: on the STT end-of-turn decision, send a small
   `user_turn_end` data message (no transcript text). Web: `heardYou` beat (a
   settle and a slow blink) before the thinking pose. Proof: latency from EOT
   log line to beat in the avatar lab, p50 under 150 ms; tests for both flag
   states.
3. **Phoneme timing from Cartesia** (agent). Flag `AVATAR_VISEMES`: request
   `add_phoneme_timestamps` on the gateway socket, shift onto the playback
   clock with the same code as `word-timings.ts` (extend it, no second
   copy), map phonemes to 6 to 8 viseme ids (`viseme-map.ts`, pure), send
   batched `viseme_track` messages ahead of the audio. Independent of
   `TTS_ALIGNED_TRANSCRIPT`. First step: dev check of the alphabet and
   arrival lead. Proof: timestamps arrive before their audio in 99% of
   replies; bytes per minute logged; no added first-audio latency (voice-eval
   numbers before and after on dev).
4. **Viseme player** (web). Schedules viseme shapes against the audio
   playback clock; with no track, RMS lid opening exactly as today. Proof:
   lip-sync offset (viseme onset vs audio onset, recorded in the lab) within
   plus or minus 60 ms at p90; barge-in clears the queue in one frame.
5. **Time of day** (web). `hourLocal` from the porch light's caller-time
   logic: night warmth, slower blink and breath after 23:00, brighter morning.
   Reuses `porch-light.ui.ts`; no second clock. Proof: tests across zones,
   reduced motion holds a static look.
6. **Rive spike** (web, lab only). Lazy-load `@rive-app/canvas-lite` in
   `/avatar-lab` with a placeholder original `.riv` that exposes the contract's
   inputs. Perf harness records fps and long tasks. Proof: the budget table
   below, measured on the reference phone; decision written into this plan.
7. **Rive rig v1** (web). Switch `riveRig`: the authored Ferni rig replaces
   the SVG face when loaded; SVG fallback on reduced motion, load failure or a
   frame-time breach for 3 s. Proof: budget held on the reference phone over a
   10-minute dev call; crisis hold test passes with Rive on.
8. **iOS contract** (Swift). The same inputs as `AliveRenderer` uniforms, fed
   by the same data messages. Proof: render tests in
   `FerniDesignTests/AliveRenderTests.swift`; 60 fps on a mid-tier iPhone.
9. **Delete what the rig replaced** once it is on in prod for two weeks: the
   duplicate expression paths the face-engine plan names, the canned
   speaking loop, and the switches that end their rollout. Grep proof in the PR.

## Proof metrics and budget

- Per-minute cost: $0 render; data messages under 1 KB/s.
- Bundle: Rive lazy chunk at most 250 KB brotli including the `.riv`; nothing
  added to the first-paint chunk (`chunkSizeWarningLimit` 500 in
  `apps/web/vite.config.ts`).
- FPS: p50 at least 55, p5 at least 45 on one named mid-tier Android phone
  (pick it in PR 6 and keep it), during speech, in Chrome. No long task over
  50 ms caused by the avatar.
- Meaning match: the face for a reply's emotion shows within 300 ms of the
  reply's first audio in 95% of replies (lab log of `reply_tone` vs face
  change).
- Lip sync: plus or minus 60 ms at p90 (PR 4).
- Safety: with the crisis face held, no input changes the face (test in every
  PR that touches inputs).
- Human check: Seth watches three dev calls with everything on and off and
  says which is Ferni.

## Turning it on

Web switches: `localStorage` override for one browser, then the `VITE_*`
build value for dev, then prod. Agent flags (`AVATAR_REPLY_TONE`,
`AVATAR_LISTEN_SIGNALS`, `AVATAR_TURN_END_SIGNAL`, `AVATAR_VISEMES`) on dev
with `lk agent update-secrets --project ferni-dev --config livekit.toml`, one
`--secrets` per key, rooms empty; prod only after a dev call is watched.
