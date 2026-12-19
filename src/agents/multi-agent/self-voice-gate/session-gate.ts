/**
 * The self-voice gate on a live call. SELF_VOICE_GATE=shadow taps Ferni's audio, scores
 * the caller's mic every 10 ms and, on each barge-in fast-path firing and each pause or
 * interruption that clears the room output, logs one SELF_VOICE_SHADOW line for the last
 * second. It changes nothing; off (the default) installs nothing at all.
 *
 * @module agents/multi-agent/self-voice-gate/session-gate
 */
import { getJobContext } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { agentAudible } from '../../../utils/playing-through.js';
import { getLogger } from '../../../utils/safe-logger.js';
import { clearEchoSuppression, markEchoSuppressed } from '../../shared/echo-suppression-state.js';
import type { LiveCallBehaviorsInput } from '../live-call-behaviors.js';
import { chainAudioSource, type Queued } from '../resume-buffer.js';
import {
  attachClientAudioTelemetryReceiver,
  type DataChannelRoomLike,
} from '../../realtime/client-audio-telemetry.js';
import { GateV0 } from './gate-v0.js';
import { MediaClock } from './media-clock.js';
import { RefRing, tapAudioSource } from './reference-tap.js';
import { createHumanAudioPlane, type HumanAudioPlane } from '../human-audio-plane.js';
import {
  buildSessionAudioDirectPart,
  cleanupSessionFrontierRuntime,
  getSessionMediaPlaneClient,
  maybeStartSessionMediaPlane,
  recordSessionAcousticReflexCue,
  resolveSessionExpressiveDirective,
} from '../frontier-voice-runtime.js';
import { expressiveTtsProsodyOn } from '../../../speech/tts-gateway/index.js';
import { directorSessions } from '../../../speech/tts-gateway/director/index.js';
import { endpointingDelays } from '../../shared/turn-patience.js';
import {
  createMicBargeInActuator,
  ensureDuplexMixerOutput,
  findDuplexMixerOutput,
  type MicBargeInActuator,
} from '../duplex-mixer-output.js';
import {
  evaluateAcousticReflex,
  getPersonaAcousticSignature,
  PersonaAcousticFilter,
  personaAcousticSignatureOn,
} from '../persona-acoustic-signature.js';
import { feedAcousticSceneFrame } from '../acoustic-scene-mirror.js';
import { feedFrontierV5Frame } from '../frontier-v5-frame-hub.js';
import { feedRoomVoiceprintFrame } from '../room-voiceprint-tracker.js';
import { rustMediaPlaneOn } from '../rust-media-plane-client.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';
import { attachVapPreEotListeners, createVapPreEotSpeculator } from '../vap-pre-eot-speculator.js';
import {
  createVapEndpointingActuator,
  type VapEndpointingActuator,
} from '../vap-endpointing-actuator.js';

const log = getLogger();

type Env = Record<string, string | undefined>;

/** off | shadow for now; the fastpath and sdk modes come with the PRs that act on it. */
export function selfVoiceGateMode(env: Env = process.env): 'off' | 'shadow' {
  return env.SELF_VOICE_GATE?.trim().toLowerCase() === 'shadow' ? 'shadow' : 'off';
}

/** A pause right after a fast-path firing is the same event: one line for both. */
const DEDUPE_MS = 300;

interface GateState {
  readonly room: RefRing;
  readonly clip: RefRing;
  readonly gate: GateV0;
  clock: MediaClock | null;
  sessionId?: string;
  lastLogAt: number;
}

const states = new WeakMap<object, GateState>();
const humanPlanes = new WeakMap<object, HumanAudioPlane>();
const bargeInActuators = new WeakMap<object, MicBargeInActuator>();
const endpointingActuators = new WeakMap<object, VapEndpointingActuator>();
const personaReflexMeta = new WeakMap<
  object,
  { personaId?: string; sessionId?: string; lastReflexAt: number }
>();
const now = (): number => performance.now();
const REFLEX_COOLDOWN_MS = 4000;

/** Retrieve the session's low-level Rust human-audio plane, if any flag enabled it. */
export function getSessionHumanAudioPlane(session: object): HumanAudioPlane | undefined {
  return humanPlanes.get(session);
}

/** Retrieve the session's live VAP + Acoustic EOT endpointing actuator, if installed. */
export function getSessionEndpointingActuator(session: object): VapEndpointingActuator | undefined {
  return endpointingActuators.get(session);
}

function ensureState(session: object, sessionId?: string): GateState {
  let state = states.get(session);
  if (!state) {
    const room = new RefRing();
    const clip = new RefRing();
    const gate = new GateV0(
      { meanSquare: (at, ms) => room.meanSquare(at, ms) + clip.meanSquare(at, ms) },
      (error) => log.warn({ sessionId, error: String(error) }, 'self-voice gate failed open')
    );
    state = { room, clip, gate, clock: null, lastLogAt: -Infinity };
    states.set(session, state);
  }
  if (sessionId) state.sessionId = sessionId;
  return state;
}

/** The gate's view of the last second, logged in shadow mode. No transcript text. */
export function logSelfVoiceShadow(session: object, trigger: 'fastpath' | 'output-cleared'): void {
  const state = states.get(session);
  if (!state) return;
  try {
    const at = now();
    if (trigger === 'output-cleared' && at - state.lastLogAt < DEDUPE_MS) return;
    state.lastLogAt = at;
    log.info({ sessionId: state.sessionId, ...state.gate.window(), trigger }, 'SELF_VOICE_SHADOW');
  } catch (error) {
    log.warn({ sessionId: state.sessionId, error: String(error) }, 'self-voice shadow log failed');
  }
}

function frameRmsDb(samples: Int16Array): number {
  if (samples.length === 0) return -96;
  let sumSq = 0;
  for (const sample of samples) {
    const s = sample / 32768;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return rms > 1e-5 ? 20 * Math.log10(rms) : -96;
}

function frameZcr(samples: Int16Array, sampleRate = 16_000): number {
  if (samples.length < 2) return 0;
  // Band-limit >20 kHz mic frames (e.g. 48 kHz WebRTC) to 16 kHz via zero-alloc boxcar decimation
  // so 8-24 kHz breath hiss doesn't inflate ZCR, returning true 16 kHz ZCR for both 16 kHz and 48 kHz.
  const effectiveSr = sampleRate > 0 ? sampleRate : 16_000;
  const step = effectiveSr > 20_000 ? Math.max(1, Math.round(effectiveSr / 16_000)) : 1;
  const decimatedLen = Math.floor(samples.length / step);
  if (decimatedLen < 2) return 0;
  let crossings = 0;
  let prev = 0;
  for (let i = 0; i < decimatedLen; i++) {
    let sum = 0;
    const base = i * step;
    for (let k = 0; k < step; k++) sum += samples[base + k] ?? 0;
    if (i > 0 && prev >= 0 !== sum >= 0) crossings += 1;
    prev = sum;
  }
  return crossings / (decimatedLen - 1);
}

const sessionIdsBySession = new WeakMap<object, string>();

function activePersonaIdForSession(session: object, fallback?: string): string {
  const fromSession = (session as { userData?: { personaId?: string } }).userData?.personaId;
  return fromSession?.trim() || fallback?.trim() || 'ferni';
}

function maybeDispatchAcousticReflex(
  session: object,
  sceneEv: { readonly kind: string; readonly confidence: number } | null | undefined,
  at: number
): void {
  const reflexMeta = personaReflexMeta.get(session);
  if (!reflexMeta || !sceneEv || at - reflexMeta.lastReflexAt < REFLEX_COOLDOWN_MS) return;
  const personaId = activePersonaIdForSession(session, reflexMeta.personaId);
  const action = evaluateAcousticReflex(personaId, sceneEv.kind, sceneEv.confidence);
  if (!action) return;
  reflexMeta.lastReflexAt = at;
  const outAudio = (
    session as { output?: { audio?: import('@livekit/agents').voice.AudioOutput | null } }
  ).output?.audio;
  findDuplexMixerOutput(outAudio)?.applyReflexBloom(
    action.presenceBoostDb,
    action.warmthBoostDb,
    action.bloomDurationMs
  );
  if (reflexMeta.sessionId) {
    recordSessionAcousticReflexCue(reflexMeta.sessionId, action.cueNote);
    const prev = directorSessions.get(reflexMeta.sessionId, personaId);
    directorSessions.update(reflexMeta.sessionId, personaId, {
      ...prev,
      emotion: action.sonicEmotion,
      speed: Math.max(0.85, Math.min(1.18, (prev.speed ?? 1.0) + action.speedDelta)),
    });
  }
  log.info(
    { sessionId: reflexMeta.sessionId, personaId, reflex: action.kind },
    'PERSONA_ACOUSTIC_REFLEX'
  );
}

function maybeForwardMicToSidecar(
  session: object,
  report: {
    readonly cleanedPcm: Int16Array;
    readonly terminalF0SlopeHzPerS: number;
    readonly energyTrendDbPerS: number;
    readonly finalSyllableLengthening: number;
    readonly hasTrailingInhale: boolean;
  } | null
): void {
  const sid = states.get(session)?.sessionId ?? sessionIdsBySession.get(session);
  const sidecar = sid ? getSessionMediaPlaneClient(sid) : null;
  if (!sidecar || !report) return;
  void sidecar
    .pushMicPcm(report.cleanedPcm, {
      terminalF0SlopeHzPerS: report.terminalF0SlopeHzPerS,
      energyTrendDbPerS: report.energyTrendDbPerS,
      finalSyllableLengthening: report.finalSyllableLengthening,
      hasTrailingInhale: report.hasTrailingInhale,
    })
    .catch(() => {});
}

function feedPlaneMicFrame(session: object, plane: HumanAudioPlane, frame: AudioFrame): boolean {
  const at = now();
  const agentActivity = agentAudible(session as { agentState?: string }) ? 1 : 0;
  const res = plane.ingestMicFrame(frame, at, agentActivity);
  const suppressed = agentActivity > 0 && res.wouldSuppress && !res.isDoubleTalk;
  markEchoSuppressed(session, suppressed, at);
  const actuator = bargeInActuators.get(session);
  const frameDurationMs =
    frame.sampleRate > 0 ? (frame.samplesPerChannel * 1000) / frame.sampleRate : 20;
  const cleanedSamples = res.report?.cleanedPcm ?? res.cleanedFrame.data;
  const rawMicRmsDb = frameRmsDb(frame.data);
  const cleanedRmsDb = frameRmsDb(cleanedSamples);
  // Physics invariant: an echo canceller can only remove echo from the mic — it can never
  // create caller speech out of a silent microphone (`0 - W * ref` ghost NLMS artifact).
  const rmsDb = Math.min(rawMicRmsDb, cleanedRmsDb);
  // v39: Use raw non-echo frame.data for ZCR so SubbandAec FFT overlap-add doesn't smooth
  // crisp unvoiced consonant onsets ("W-/s-") on real barge-ins; rmsDb still uses cleanedSamples.
  const zcrSamples = res.wouldSuppress ? cleanedSamples : frame.data;
  const zcr = frameZcr(zcrSamples, frame.sampleRate);
  // Crisp frame-level energy for multi-burst duplex barge-in (no 120 ms hangover blurring inter-word pauses).
  const actuatorVoiceActivity = rawMicRmsDb >= -38 && cleanedRmsDb >= -38;
  const hasVoiceActivity =
    actuatorVoiceActivity ||
    (rawMicRmsDb >= -42 && (res.report ? res.report.silenceMs <= 120 : false));
  const isSecondarySpeaker = res.report?.isSecondarySpeaker ?? false;
  if (actuator && frame.sampleRate > 0) {
    actuator.onMicFrame({
      frameDurationMs,
      pGenuine: res.pGenuine,
      rmsDb,
      zcr,
      hasVoiceActivity: actuatorVoiceActivity,
      wouldSuppress: res.wouldSuppress,
      isSecondarySpeaker,
      nowMs: at,
    });
  }
  const cleanedSr = res.cleanedFrame.sampleRate;
  feedRoomVoiceprintFrame(session, cleanedSamples, {
    isSecondarySpeaker,
    hasVoiceActivity,
    frameDurationMs,
    sampleRate: cleanedSr,
    nowMs: at,
  });
  feedAcousticSceneFrame(session, cleanedSamples, {
    hasVoiceActivity,
    frameDurationMs,
    sampleRate: cleanedSr,
  });
  feedFrontierV5Frame(session, res.report, res.vapProjection?.pShift ?? 0, agentActivity > 0, at);
  maybeDispatchAcousticReflex(session, res.report?.sceneEvent, at);
  maybeForwardMicToSidecar(session, res.report);
  return suppressed;
}

/** Every inbound mic frame (agent-setup.ts): Rust AEC gates single-talk echo before backchannel/prosody. */
export function micFrameTap(
  session: object,
  frame: AudioFrame,
  backchannel: { processAudioFrame: (frame: AudioFrame) => void } | null | undefined
): AudioFrame {
  let suppressed = false;
  const plane = humanPlanes.get(session);
  if (plane) {
    try {
      suppressed = feedPlaneMicFrame(session, plane, frame);
    } catch (error) {
      log.warn({ error: String(error) }, 'human-audio-plane mic tap failed');
    }
  }
  if (!suppressed) backchannel?.processAudioFrame(frame);
  const state = states.get(session);
  if (state) {
    try {
      state.clock ??= new MediaClock(frame.sampleRate);
      const at = state.clock.stamp(frame.samplesPerChannel, now());
      state.gate.pushMic(frame.data, at, frame.channels, frame.sampleRate);
    } catch (error) {
      log.warn({ sessionId: state.sessionId, error: String(error) }, 'self-voice mic tap failed');
    }
  }
  return suppressed
    ? AudioFrame.create(frame.sampleRate, frame.channels, frame.samplesPerChannel)
    : frame;
}

/** The backchannel clips play from the same phone speaker: they are reference too. */
export function tapClipSource(session: object, source: unknown, env: Env = process.env): void {
  if (selfVoiceGateMode(env) === 'off') return;
  tapAudioSource(source, ensureState(session).clip, { now });
}

function isQueued(val: unknown): val is Queued {
  return typeof val === 'object' && val !== null;
}

function isDataChannelRoom(val: unknown): val is DataChannelRoomLike {
  return (
    typeof val === 'object' &&
    val !== null &&
    'on' in val &&
    'off' in val &&
    typeof val.on === 'function' &&
    typeof val.off === 'function'
  );
}

function attachPlaneActuators(
  input: LiveCallBehaviorsInput,
  plane: HumanAudioPlane,
  endpointActuator: VapEndpointingActuator,
  env: Env
): void {
  const events = input.sessionWithEvents as {
    on?: (event: string, h: (ev: unknown) => void) => void;
  };
  const sigOn = personaAcousticSignatureOn(env);
  const personaId = env.PERSONA_ID?.trim() || 'ferni';
  const personaFilter = sigOn ? new PersonaAcousticFilter(personaId) : null;
  if (sigOn) {
    personaReflexMeta.set(input.session, {
      personaId,
      sessionId: input.sessionId,
      lastReflexAt: -Infinity,
    });
  }
  if (plane.flags.duplexAudioMixer) {
    const mountMixer = (): void => {
      ensureDuplexMixerOutput(input.session, plane, personaFilter, input.sessionId);
    };
    mountMixer();
    bargeInActuators.set(
      input.session,
      createMicBargeInActuator(input.session, plane, input.sessionId, env)
    );
    if (events.on) {
      for (const event of ['speech_created', 'agent_state_changed', 'user_state_changed']) {
        events.on(event, mountMixer);
        input.sessionEventHandlers.push({ event, handler: mountMixer });
      }
    }
  }
  if (events.on && (plane.flags.rustVapProjection || plane.flags.rustAcousticEot)) {
    const onAgentState = (ev: unknown): void => {
      const st = (ev as { newState?: string } | undefined)?.newState;
      if (st === 'speaking') endpointActuator.restoreBaseDelay();
    };
    events.on('agent_state_changed', onAgentState);
    input.sessionEventHandlers.push({ event: 'agent_state_changed', handler: onAgentState });
  }
  attachSmartTurnVadEot(input, plane, endpointActuator, env);
  if (input.sessionId && (plane.flags.audioDirectTurn || expressiveTtsProsodyOn(env))) {
    const sid = input.sessionId;
    const onFinal = (ev: unknown): void => {
      const t = (ev as { transcript?: string; isFinal?: boolean }) ?? {};
      if (!t.isFinal || !t.transcript) return;
      buildSessionAudioDirectPart(plane, { transcript: t.transcript }, sid);
      resolveSessionExpressiveDirective(sid, plane, {
        personaId: activePersonaIdForSession(input.session, env.PERSONA_ID),
        env,
      });
    };
    if (events.on) {
      events.on('user_input_transcribed', onFinal);
      input.sessionEventHandlers.push({ event: 'user_input_transcribed', handler: onFinal });
    }
  }
}

function installHumanAudioPlaneForSession(input: LiveCallBehaviorsInput, env: Env): void {
  if (input.sessionId) sessionIdsBySession.set(input.session, input.sessionId);
  const initialPersonaId = activePersonaIdForSession(input.session, env.PERSONA_ID);
  const sigBiasMs = personaAcousticSignatureOn(env)
    ? getPersonaAcousticSignature(initialPersonaId).turnGapBiasMs
    : 0;
  const endpointActuator = createVapEndpointingActuator(
    input.session,
    endpointingDelays(env).minEndpointingDelay + sigBiasMs,
    input.sessionId
  );
  const vapSpeculator = createVapPreEotSpeculator({
    sessionId: input.sessionId,
    endpointActuator,
    env,
  });
  const plane = createHumanAudioPlane({
    env,
    sessionId: input.sessionId,
    onSpeculativeTurnShift: (proj) => {
      if (vapSpeculator) {
        vapSpeculator.onSpeculativeTurnShift(proj);
      } else {
        endpointActuator.onSpeculativeTurnShift(proj);
      }
    },
    onBackchannelWindow: (proj) => {
      const safeValley = vapSpeculator?.onBackchannelWindow(proj) ?? false;
      log.debug(
        { sessionId: input.sessionId, pBackchannel: proj.pBackchannel, safeValley },
        'VAP backchannel slot'
      );
    },
  });
  attachVapPreEotListeners(input, vapSpeculator);
  if (plane) {
    humanPlanes.set(input.session, plane);
    endpointingActuators.set(input.session, endpointActuator);
    attachPlaneActuators(input, plane, endpointActuator, env);
    try {
      const { room }: { room: unknown } = getJobContext();
      if (isDataChannelRoom(room)) {
        input.cleanupFunctions.push(
          attachClientAudioTelemetryReceiver(room, (payload) => {
            plane.ingestClientTelemetry(payload);
          })
        );
      }
    } catch {
      // No active LiveKit job context (unit tests or offline harness)
    }
  }
  if (input.sessionId) {
    void maybeStartSessionMediaPlane(input.sessionId, env);
    const sid = input.sessionId;
    if (plane || rustMediaPlaneOn(env)) {
      input.cleanupFunctions.push(() => {
        clearEchoSuppression(input.session);
        cleanupSessionFrontierRuntime(sid);
      });
    }
  }
}

/** Tap the room output now and whenever the room replaces it (never-silent-install triggers). */
export function installSelfVoiceGate(input: LiveCallBehaviorsInput, env: Env = process.env): void {
  try {
    installHumanAudioPlaneForSession(input, env);
  } catch (error) {
    log.warn(
      { sessionId: input.sessionId, error: String(error) },
      'human-audio-plane install failed'
    );
  }
  if (selfVoiceGateMode(env) === 'off') return;
  const { session, sessionId, sessionEventHandlers } = input;
  // Shadow must never break call setup: a failure here only loses the shadow logs.
  try {
    const state = ensureState(session, sessionId);
    const onClear = (): void => logSelfVoiceShadow(session, 'output-cleared');
    const tapRoom = (): void => {
      try {
        const { audio } = session.output; // Queued's fields are all optional
        const output = isQueued(audio) ? audio : undefined;
        tapAudioSource(chainAudioSource(output), state.room, { now, onClear });
      } catch (error) {
        log.warn({ sessionId, error: String(error) }, 'self-voice room tap failed');
      }
    };
    tapRoom();
    const events = input.sessionWithEvents as { on: (event: string, h: () => void) => void };
    for (const event of ['speech_created', 'agent_state_changed', 'user_state_changed']) {
      events.on(event, tapRoom);
      sessionEventHandlers.push({ event, handler: tapRoom });
    }
  } catch (error) {
    log.warn({ sessionId, error: String(error) }, 'self-voice gate install failed');
  }
}
