/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly DEV: boolean;
  readonly PROD: boolean;
  readonly MODE: string;
  readonly BASE_URL: string;
  readonly SSR: boolean;
  /** "true" shows "Continue with Apple" on the web sign-in gate (config/apple-web-signin-flag.ts). */
  readonly VITE_APPLE_WEB_SIGNIN?: string;
  /** "on" or "true" gives the call its own room on phones (config/call-room-flag.ts). */
  readonly VITE_CALL_ROOM?: string;
  /** "false" turns gate-first paint off: Home paints first, the gate fades in over it (ui/gate-first.ui.ts). */
  readonly VITE_GATE_FIRST?: string;
  /** "on" or "true" turns an avatar motion switch on for the build (config/motion-flags.ts). */
  readonly VITE_NATURAL_BLINK?: string;
  readonly VITE_LID_BLEND?: string;
  readonly VITE_GAZE?: string;
  readonly VITE_LISTEN_NODS?: string;
  readonly VITE_SPRING_BODY?: string;
  readonly VITE_WEIGHTED_EASING?: string;
  readonly VITE_SPEECH_BEATS?: string;
  readonly VITE_THINKING_GLANCE?: string;
  readonly VITE_TURN_GESTURES?: string;
  readonly VITE_FACE_ENGINE?: string;
  readonly VITE_EXPRESSION_ARBITER?: string;
  readonly VITE_REPLY_TONE?: string;
  readonly VITE_SOUND_DIRECTOR?: string;
  readonly VITE_SIDEKICK_ACTING?: string;
  readonly VITE_READABLE_CAPS?: string;
  readonly VITE_WELCOME_FACE?: string;
  readonly VITE_MOOD_ACTING?: string;
  readonly VITE_MEMORY_CHIME?: string;
  readonly VITE_PERSONA_MOTION?: string;
  /** "true" starts the seeds economy, toast and display (config/seeds-flag.ts). Off: seeds are cut. */
  readonly VITE_SEEDS?: string;
  /** "true" shows Cancel and Reschedule in When I'll Reach Out (config/reach-out-actions-flag.ts). */
  readonly VITE_REACH_OUT_ACTIONS?: string;
  /** "true" shows "The sound didn't start" when Ferni's audio never plays (config/audio-start-watch-flag.ts). */
  readonly VITE_WEB_AUDIO_START_WATCH?: string;
  /** "true" sends the agent this call's start moments (config/client-timing-send-flag.ts). */
  readonly VITE_CLIENT_TIMING_SEND?: string;
  /** "true" enables custom agent creation/management UI (config/custom-agents-ui-flag.ts). */
  readonly VITE_CUSTOM_AGENTS_UI?: string;
  /** "true" enables journal moment capture (config/journal-capture-flag.ts). */
  readonly VITE_JOURNAL_CAPTURE?: string;
  /** "true" enables legacy sharing invites (config/legacy-sharing-flag.ts). */
  readonly VITE_LEGACY_SHARING?: string;
  /** "true" enables memory control panel (ui/memory/remembered.ts). */
  readonly VITE_MEMORY_CONTROL?: string;
  /** "true" enables unified overlay host (ui/overlay/overlay-flag.ts). */
  readonly VITE_OVERLAY_HOST?: string;
  /** "true" enables pattern insights panel (config/pattern-insights-flag.ts). */
  readonly VITE_PATTERN_INSIGHTS?: string;
  /** "true" enables extra personalization items (config/personalize-extras-flag.ts). */
  readonly VITE_PERSONALIZE_EXTRAS?: string;
  /** "true" enables late-night porch light glow (ui/porch-light.ui.ts). */
  readonly VITE_PORCH_LIGHT?: string;
  /** "true" keeps teammates in stable roster slots (ui/roster-order.ts). */
  readonly VITE_ROSTER_STABLE?: string;
  /** "true" enables sanctuary chat step (config/sanctuary-chat-flag.ts). */
  readonly VITE_SANCTUARY_CHAT?: string;
  /** "true" enables live speaker cues & Tap-to-Interrupt (ui/speaker-cues.ui.ts). */
  readonly VITE_SPEAKER_CUES?: string;
  /** "true" enables voice clone creation (config/voice-clone-flag.ts). */
  readonly VITE_VOICE_CLONE_CREATION?: string;
  /** "true" enables waitlist waiting screen (ui/waiting-screen.ui.ts). */
  readonly VITE_WAITLIST_SCREEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** The app's version, set by vite.config.ts `define`. Undefined under vitest. */
declare const __FERNI_APP_VERSION__: string | undefined;
