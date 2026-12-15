/**
 * The self-voice gate on a live call. SELF_VOICE_GATE=shadow taps Ferni's audio, scores
 * the caller's mic every 10 ms and, on each barge-in fast-path firing and each pause or
 * interruption that clears the room output, logs one SELF_VOICE_SHADOW line for the last
 * second. It changes nothing; off (the default) installs nothing at all.
 *
 * @module agents/multi-agent/self-voice-gate/session-gate
 */
import { getJobContext } from '@livekit/agents';
import type { AudioFrame } from '@livekit/rtc-node';
import { getLogger } from '../../../utils/safe-logger.js';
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
  resolveSessionExpressiveDirective,
} from '../frontier-voice-runtime.js';
import { expressiveTtsProsodyOn } from '../../../speech/tts-gateway/index.js';
import { rustMediaPlaneOn } from '../rust-media-plane-client.js';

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
const now = (): number => performance.now();

/** Retrieve the session's low-level Rust human-audio plane, if any flag enabled it. */
export function getSessionHumanAudioPlane(session: object): HumanAudioPlane | undefined {
  return humanPlanes.get(session);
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

/** Every inbound mic frame (agent-setup.ts): the backchannel gets it as before, then the gate. */
export function micFrameTap(
  session: object,
  frame: AudioFrame,
  backchannel: { processAudioFrame: (frame: AudioFrame) => void } | null | undefined
): void {
  backchannel?.processAudioFrame(frame);
  const plane = humanPlanes.get(session);
  if (plane) {
    try {
      const res = plane.ingestMicFrame(frame, now());
      const sid = states.get(session)?.sessionId;
      const sidecar = sid ? getSessionMediaPlaneClient(sid) : null;
      if (sidecar && res.report) {
        void sidecar
          .pushMicPcm(res.report.cleanedPcm, {
            terminalF0SlopeHzPerS: res.report.terminalF0SlopeHzPerS,
            energyTrendDbPerS: res.report.energyTrendDbPerS,
            finalSyllableLengthening: res.report.finalSyllableLengthening,
            hasTrailingInhale: res.report.hasTrailingInhale,
          })
          .catch(() => {});
      }
    } catch (error) {
      log.warn({ error: String(error) }, 'human-audio-plane mic tap failed');
    }
  }
  const state = states.get(session);
  if (!state) return;
  try {
    state.clock ??= new MediaClock(frame.sampleRate);
    const at = state.clock.stamp(frame.samplesPerChannel, now());
    state.gate.pushMic(frame.data, at, frame.channels, frame.sampleRate);
  } catch (error) {
    log.warn({ sessionId: state.sessionId, error: String(error) }, 'self-voice mic tap failed');
  }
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

/** Tap the room output now and whenever the room replaces it (never-silent-install triggers). */
export function installSelfVoiceGate(input: LiveCallBehaviorsInput, env: Env = process.env): void {
  try {
    const plane = createHumanAudioPlane({
      env,
      sessionId: input.sessionId,
      onSpeculativeTurnShift: (proj) => {
        log.debug(
          { sessionId: input.sessionId, pShift: proj.pShift, entropy: proj.entropy },
          'VAP speculative turn-shift window'
        );
      },
      onBackchannelWindow: (proj) => {
        log.debug(
          { sessionId: input.sessionId, pBackchannel: proj.pBackchannel },
          'VAP backchannel slot'
        );
      },
    });
    if (plane) {
      humanPlanes.set(input.session, plane);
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
      if (plane && (plane.flags.audioDirectTurn || expressiveTtsProsodyOn(env))) {
        const events = input.sessionWithEvents as {
          on?: (event: string, h: (ev: unknown) => void) => void;
        };
        const onFinal = (ev: unknown): void => {
          const t = (ev as { transcript?: string; isFinal?: boolean }) ?? {};
          if (!t.isFinal || !t.transcript) return;
          buildSessionAudioDirectPart(plane, { transcript: t.transcript });
          resolveSessionExpressiveDirective(sid, plane, { env });
        };
        if (events.on) {
          events.on('user_input_transcribed', onFinal);
          input.sessionEventHandlers.push({ event: 'user_input_transcribed', handler: onFinal });
        }
      }
      if (plane || rustMediaPlaneOn(env)) {
        input.cleanupFunctions.push(() => cleanupSessionFrontierRuntime(sid));
      }
    }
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
