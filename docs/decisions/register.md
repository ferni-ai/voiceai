# Decision register

Seth's standing product and design decisions, one entry each, so every
platform builds to the same call. Before you change something one of these
covers, read its entry. To change a decision, ask Seth, then edit the entry
and its rule in the same PR.

Each entry says how it is enforced:

- **rule `<id>`**: checked in CI by
  `src/__tests__/decisions/decision-register.test.ts`, which reads the real
  source files. That test also fails when this file names a rule it doesn't
  have, or it has a rule this file doesn't name.
- **pending `<id>`**: the rule is written as a to-do in that test and is not
  enforced yet; the entry says why.
- **existing test**: another test already enforces it; the entry names it.
- **manual**: no mechanical check. Reviewers hold the line.

The rules run in the Unit Tests job's full suite, which the merge queue always
runs. On a pull request that job runs only tests whose imports reach a changed
file, and these rules read Swift, CSS and JSON as text, so a PR that breaks
one hears about it in the queue rather than at PR time.

## D1. The caps are cutouts in the page colour

- **Decision:** the avatar's caps, the domes over the top and bottom of the
  head, are cutouts filled with the page colour (`--color-background-primary`)
  in every theme. They carve the head's edge instead of sitting on top of it:
  no white or ivory fill, no rim, and no theme paints its own cap colour. The
  caps are the expression metaphor: no eyebrows, mouth or other features are
  added (Seth, 2026-12-08: expression comes only from shape, posture and
  motion).
- **Decided:** Seth, 2026-12-08 ("they should just be cutouts like we had a
  couple of months ago"), shipped in web #4888. This returns to the
  2026-10-11 call (#995) and replaces the 2026-10-23 white and ivory caps
  (#2550) and the 2026-10-29 persona rim.
- **Why:** solid white caps and the rim read as pads laid over the head. A
  cutout keeps one silhouette whose top and bottom edges move. A face-coloured
  lid still cuts a crescent out of the avatar (the iOS regression of
  2026-10-20), so the cap takes the page colour, never the face's.
- **Enforcement:**
  - web: existing test `apps/web/tests/ui/avatar-motion/lid-colour.test.ts`:
    `inline-styles.css` fills `.lid-top`/`.lid-bottom` with
    `var(--color-background-primary)` and no theme overrides it, there is no
    rim, the lid paths fall back to the zen page colour without a stylesheet,
    and the injected expression styles set no lid fill.
  - iOS: pending `lid-caps-ios-alive`. On main the canvas avatar clips its
    lids and draws no caps. Turn the to-do into a rule when the Alive renderer
    (`AliveShader.swift`) draws the cutout caps.
- **Scope:** web, iOS.

## D2. No "AI" in user-facing labels, and no on-screen AI notice

- **Decision:** no label, badge or banner in the apps says "AI", Ferni's
  included. The role pill shows just the role ("Life coach", fallback
  "Friend").
- **Decided:** Seth, 2026-10-12 (#1122).
- **Why:** Ferni is a friend in the app. Seth chose this after the
  companion-chatbot disclosure laws were raised. It doesn't change the rule
  that Ferni never denies being an AI when sincerely asked.
- **Exception:** on calls to third parties the opener says
  "<user>'s AI friend" (#624); see D3.
- **Enforcement:**
  - existing test `apps/web/tests/ui/ai-role-label.test.ts`: every role label
    in en-US/en-GB, and every speaker's label.
  - rule `no-ai-web-locales`: every string in every web locale file
    (`apps/web/src/i18n/locales/*.json`), for "AI", "A.I.", "KI", "IA" as
    whole words and "artificial intelligence".
  - rule `no-ai-ios-strings`: every string literal in the iOS app and package
    sources (not tests, not log calls), the usage descriptions in `Info.plist`,
    and any `*.xcstrings` catalogue.
  - manual: strings hard-coded in web TypeScript and HTML
    (`apps/web/src/**/*.ts`, `apps/web/index.html`); they also carry
    developer text, so a scan would not be exact. App Store copy
    (`apps/ios-native/AppStore/METADATA.md`) is marketing, not the app, and is
    out of scope.
- **Scope:** web, iOS.

## D3. Ferni speaks as himself; AI disclosure only in the third-party opener

- **Decision:** no AI-disclosure prompt changes, no start-of-call disclosure
  or reminders on users' own calls. On calls to other people the opener is
  "Hi <name>, it's Ferni, <user>'s AI friend", and nothing more.
- **Decided:** Seth, 2026-10-10 and 2026-10-11. Source: `AGENTS.md` ("No
  AI-disclosure prompt changes").
- **Why:** with users Ferni is a friend; with people who never signed up the
  disclosure is required and honest.
- **Enforcement:** existing test
  `src/agents/outbound-call/__tests__/call-screener.test.ts` pins the opener's
  words. Prompts: manual.
- **Scope:** server, spoken text.

## D4. No em dashes, ellipses or stage directions in spoken text

- **Decision:** what Ferni says has no em dashes, no ellipses and no stage
  directions. A hint asking for a restart or trailing off carries a written
  example in commas and full stops.
- **Decided:** source `AGENTS.md` (voice text rules) and
  `src/agents/personas/speech-markup-notes.ts`.
- **Why:** TTS reads dashes and ellipses badly, and the model writes `,,` when
  asked to trail off without an example.
- **Enforcement:** no repo-wide lint (persona content JSON has hundreds of em
  dashes in non-spoken fields, so a scan isn't exact). Existing tests guard
  the scripted lines module by module, e.g.
  `src/agents/voice-agent/phases/__tests__/demo-call-cap.test.ts`,
  `src/agents/multi-agent/__tests__/resume-after-drop.test.ts`,
  `src/agents/multi-agent/__tests__/family-table.test.ts`,
  `src/tools/domains/information/__tests__/web-search.test.ts`,
  `src/agents/outbound-call/__tests__/call-screener.test.ts`. Stage
  directions: `src/tests/stage-direction-*.test.ts` in Integration Tests
  (ci.yml: merge queue and nightly) and
  `src/speech/__tests__/ssml-tagger.test.ts` in Unit Tests.
  Everything else: manual.
- **Scope:** spoken text.

## D5. At most 4 earcons a call

- **Decision:** a call plays at most four earcons (arrival, handoffs,
  goodbye), at least 20 s apart, never over someone talking.
- **Decided:** source: sound director (#1689, 2026-10-17) and the iOS
  EarconDirector (ios-motion-spec section 7.1 item 7).
- **Why:** before the director a call start was three chimes and chimes
  landed over Ferni's voice.
- **Enforcement:**
  - web: rule `earcon-cap-web`. `MAX_EARCONS_PER_CALL` in
    `apps/web/src/services/sound-director.ts` is 4.
    (`sound-director.test.ts` checks the director honours the constant,
    whatever its value.)
  - iOS: rule `earcon-cap-ios`. The `playedThisCall < 4` guard in
    `EarconDirector.swift`. That file is on the iOS train, so the rule is
    skipped until it lands on main and enforces from then on.
- **Scope:** web, iOS.

## D6. New behaviour ships behind a flag that is off by default

- **Decision:** a new behaviour merges behind an env flag that is off by
  default, defined as one file in `src/config/flags/`; it goes on in dev
  first, prod after it's been heard on dev.
- **Decided:** source `AGENTS.md` (How work ships, step 3) and
  `src/config/flag-manifest.ts` ("experiment: off by default").
- **Why:** unproven work can merge without changing what callers hear.
- **Enforcement:**
  - rule `experiment-flags-default-off`: every flag of kind `experiment` in
    `FLAG_MANIFEST` defaults to `off` or `shadow` (shadow logs and never
    acts).
  - existing test `src/config/__tests__/flag-manifest-contract.test.ts`:
    the `flags/` layout, one file per flag.
  - existing test `src/config/__tests__/flag-manifest.test.ts`: every env flag
    read in `src/` is in the manifest.
  - manual: whether a change needs a flag at all, and whether its kind is
    honest.
- **Scope:** server.

## D7. A friend never just goes silent

- **Decision:** a caller turn that got a reply attempt but no speech gets a
  short human line ("Sorry, I lost my train of thought there. Say that
  again?"), never silence.
- **Decided:** source `src/agents/multi-agent/never-silent.ts` (after the
  2026-10-11 silent-agent outage, #989). Behind `NEVER_SILENT`.
- **Why:** agents joined calls, heard every turn and said nothing; nothing in
  the call noticed.
- **Enforcement:** existing tests
  `src/agents/multi-agent/__tests__/never-silent.test.ts` and
  `never-silent.sdk.test.ts` (fault injection on a real session).
- **Scope:** server, spoken text.

## D8. Keep Ferni's cute feature names, with plain subtitles

- **Decision:** keep the warm names ("The Chronicle", "The Sanctuary", "Our
  Story"); pair each with a short plain subtitle; one name per feature
  everywhere (menu, screen title, voice).
- **Decided:** Seth, 2026-10-18.
- **Why:** the names are Ferni's character. Fix discoverability with
  subtitles, grouping, search and contextual entry points, not renaming.
- **Enforcement:** manual.
- **Scope:** web, iOS, spoken text.

## D9. Idle sounds and animation only when earned

- **Decision:** idle hums, whistles and idle animation are earned: never on a
  first call, only in light calls, the whistle at most every other call, and
  never after a heavy turn or a goodbye.
- **Decided:** Seth, 2026-10-22 (sounds audit).
- **Why:** an idle sound in a heavy moment, or every call, reads as a tic.
- **Enforcement:** the heavy-turn part is in #2413 ("no idle hum, whistle or
  yawn after a heavy turn or goodbye"). The rest: manual.
- **Scope:** web, iOS, server.

## D10. Legends speak as the real people, only with estate consent

- **Decision:** a legend may speak as the real person it is named for, in
  that person's cloned voice, only when the person's estate has given written
  consent covering the name, the voice and new words spoken as them. The
  consent is held by the owner off the repo; the repo keeps a record that it
  exists, what it covers and when it was attested, never the document or who
  signed it. Each legend's voice id comes from its own setting. A legend never
  claims to be alive; asked sincerely, it says it is an AI recreation of the
  person, made with their family's blessing (D3 is otherwise unchanged).
  Living people's clones stay withheld until their own consent is on file.
- **Decided:** the owner, 2026-11-08 (legends as real people) and 2026-11-14
  (consent attested for John C. "Jack" Bogle, John F. Kennedy and Franklin
  D. Roosevelt). Replaces the 2026-10-11 call that legends are fictional
  characters on stock voices. Plan: `docs/plans/2026-11-12-one-roster.md`
  (3.3, R9).
- **Why:** consent is what separates honouring someone from impersonating
  them.
- **Enforcement:** existing tests
  `src/personas/roster/__tests__/voice-records.test.ts` (the records name a
  voice setting and never hold a voice id) and
  `src/services/custom-agent/__tests__/custom-agent-legend-voice.test.ts` (a
  custom agent never gets a configured legend voice). The admission check
  (no legend speaks as the person until its record, its voice setting and an
  off-by-default flag all allow it) comes with the change that routes calls
  to it. Prompt content: manual.
- **Scope:** server, spoken text.
