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
import {
  clearEchoSuppression,
  markEchoSuppressed,
  markWave2MicActive,
  registerPreWave2MicTap,
} from '../../shared/echo-suppression-state.js';
import type { LiveCallBehaviorsInput } from '../live-call-behaviors.js';
import { chainAudioSource, type Queued } from '../resume-buffer.js';
import {
  attachClientAudioTelemetryReceiver,
  type DataChannelRoomLike,
} from '../../realtime/client-audio-telemetry.js';
import { GateV0 } from './gate-v0.js';
import { MediaClock } from './media-clock.js';
import {
  forwardMicToSidecar,
  frameRmsDb,
  frameZcr,
  markPlayoutClockRefActive,
  pushPlayoutReferenceForMicFrame,
} from './playout-ref-sync.js';
import { RefRing, tapAudioSource } from './reference-tap.js';
import { createHumanAudioPlane, type HumanAudioPlane } from '../human-audio-plane.js';
import {
  buildSessionAudioDirectPart,
  cleanupSessionFrontierRuntime,
  getSessionBinaryMediaPlaneClient,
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
      (error) => log.warn({ sessionId, error: String(error) }, 'self-voice gate failed open'),
      { fastInitialLock: true }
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

function feedPlaneMicFrame(
  session: object,
  plane: HumanAudioPlane,
  frame: AudioFrame,
  gateP?: number,
  gateConfidentLock = false
): boolean {
  const at = now();
  const agentActivity = agentAudible(session as { agentState?: string }) ? 1 : 0;
  const res = plane.ingestMicFrame(frame, at, agentActivity);
  // v52-v59: Combine phase-domain Rust SubbandAec with Opus-phase-immune 10 ms log-envelope
  // GateV0 only when GateV0 holds a high-confidence echo lock (never suppresses clean calls).
  // GateV0 already passes genuine caller double-talk via gateP >= 0.73 (+6 dB over predicted echo),
  // so never let phase-domain NLMS's false isDoubleTalk on Opus-scrambled echo cancel gateEcho.
  const gateEcho =
    plane.flags.rustSubbandAec && gateConfidentLock && gateP !== undefined && gateP < 0.35;
  const suppressed = (res.wouldSuppress && !res.isDoubleTalk) || gateEcho;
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
  const zcrSamples = suppressed ? cleanedSamples : frame.data;
  const zcr = frameZcr(zcrSamples, frame.sampleRate);
  // Crisp frame-level energy for multi-burst duplex barge-in (no 120 ms hangover blurring inter-word pauses).
  // Also catch quiet unvoiced fricative onsets ("s-"/"sh-" in "Wait, sorry...") at -42..-38 dB when ZCR >= 0.14.
  const crispFricativeOnset = rawMicRmsDb >= -42 && cleanedRmsDb >= -42 && zcr >= 0.14;
  const actuatorVoiceActivity = (rawMicRmsDb >= -38 && cleanedRmsDb >= -38) || crispFricativeOnset;
  const hasVoiceActivity =
    actuatorVoiceActivity ||
    (rawMicRmsDb >= -42 && (res.report ? res.report.silenceMs <= 120 : false));
  const isSecondarySpeaker = res.report?.isSecondarySpeaker ?? false;
  if (actuator && frame.sampleRate > 0) {
    actuator.onMicFrame({
      frameDurationMs,
      pGenuine: gateEcho && gateP !== undefined ? Math.min(res.pGenuine, gateP) : res.pGenuine,
      rmsDb,
      zcr,
      hasVoiceActivity: actuatorVoiceActivity,
      wouldSuppress: suppressed,
      isSecondarySpeaker,
      nowMs: at,
    });
  }
  const cleanedSr = res.cleanedFrame.sampleRate;
  feedRoomVoiceprintFrame(session, cleanedSamples, {
    isSecondarySpeaker,
    echoSuppressed: suppressed,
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
  forwardMicToSidecar(
    states.get(session)?.sessionId ?? sessionIdsBySession.get(session),
    res.report
  );
  return suppressed;
}

function processMicTapFrame(
  session: object,
  frame: AudioFrame,
  backchannel: { processAudioFrame: (frame: AudioFrame) => void } | null | undefined
): AudioFrame {
  let suppressed = false;
  const plane = humanPlanes.get(session);
  const state = states.get(session);
  let gateP: number | undefined;
  let gateConfidentLock = false;
  if (state) {
    try {
      if (!state.clock || state.clock.sampleRate !== frame.sampleRate) {
        state.clock = new MediaClock(frame.sampleRate);
      }
      const micStartMs = state.clock.stamp(frame.samplesPerChannel, now());
      if (plane) pushPlayoutReferenceForMicFrame(plane, state.room, state.clip, micStartMs, frame);
      state.gate.pushMic(frame.data, micStartMs, frame.channels, frame.sampleRate);
      gateP = state.gate.lastP();
      gateConfidentLock = state.gate.isConfidentLock();
    } catch (error) {
      log.warn({ sessionId: state.sessionId, error: String(error) }, 'self-voice mic tap failed');
    }
  }
  if (plane) {
    try {
      suppressed = feedPlaneMicFrame(session, plane, frame, gateP, gateConfidentLock);
    } catch (error) {
      log.warn({ error: String(error) }, 'human-audio-plane mic tap failed');
    }
  }
  if (!suppressed) backchannel?.processAudioFrame(frame);
  return suppressed
    ? AudioFrame.create(frame.sampleRate, frame.channels, frame.samplesPerChannel)
    : frame;
}

/** Every inbound mic frame (agent-setup.ts): Rust AEC + GateV0 gate single-talk echo before backchannel/prosody. */
export function micFrameTap(
  session: object,
  frame: AudioFrame,
  backchannel: { processAudioFrame: (frame: AudioFrame) => void } | null | undefined
): AudioFrame {
  markWave2MicActive(session);
  return processMicTapFrame(session, frame, backchannel);
}

/** The backchannel clips play from the same phone speaker: they are reference too. */
export function tapClipSource(session: object, source: unknown, env: Env = process.env): void {
  const needsAecRef = humanPlanes.get(session)?.flags.rustSubbandAec ?? false;
  if (selfVoiceGateMode(env) === 'off' && !needsAecRef) return;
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
    getBinaryMediaPlaneClient: () => getSessionBinaryMediaPlaneClient(input.sessionId),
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
  const shadowOn = selfVoiceGateMode(env) !== 'off';
  const plane = humanPlanes.get(input.session);
  const needsPlayoutRef = plane?.flags.rustSubbandAec ?? false;
  if (!shadowOn && !needsPlayoutRef) return;
  const { session, sessionId, sessionEventHandlers } = input;
  try {
    const state = ensureState(session, sessionId);
    const onClear = shadowOn
      ? (): void => logSelfVoiceShadow(session, 'output-cleared')
      : undefined;
    const tapRoom = (): void => {
      try {
        const { audio } = session.output; // Queued's fields are all optional
        const output = isQueued(audio) ? audio : undefined;
        const source = chainAudioSource(output);
        if (source) {
          tapAudioSource(source, state.room, { now, onClear });
          if (plane && needsPlayoutRef) markPlayoutClockRefActive(plane);
        }
      } catch (error) {
        log.warn({ sessionId, error: String(error) }, 'self-voice room tap failed');
      }
    };
    tapRoom();
    if (plane && needsPlayoutRef) {
      registerPreWave2MicTap(session, (frame) => {
        processMicTapFrame(session, frame, null);
      });
    }
    const events = input.sessionWithEvents as { on: (event: string, h: () => void) => void };
    for (const event of ['speech_created', 'agent_state_changed', 'user_state_changed']) {
      events.on(event, tapRoom);
      sessionEventHandlers.push({ event, handler: tapRoom });
    }
  } catch (error) {
    log.warn({ sessionId, error: String(error) }, 'self-voice gate install failed');
  }
}
