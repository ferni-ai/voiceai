/**
 * Single-writer call orchestrator bridging `call-machine.ts` and `conductor.ts`
 * into the live voice app: advances call state, runs lifecycle timers, watches
 * LiveKit speaker signals, and dispatches `ferni:connected`/`ferni:disconnected`
 * once per call from machine effects.
 *
 * @module app/call/call-orchestrator
 */

import { REDUCED_MOTION } from '../../config/motion-sequences.js';
import type { ConnectFailureKind } from '../../services/connect-failure.js';
import { isPlannedGoodbye, reconnectPromptOn } from '../../services/planned-goodbye.js';
import { isSoundOn } from '../../services/sound-director.js';
import type { ConnectionState, DataMessage } from '../../types/events.js';
import type { SpeakerId } from '../../types/persona.js';
import { watchSpeakerSignals, type CueRoom } from '../../ui/speaker-cues-signals.js';
import { createLogger } from '../../utils/logger.js';
import { CONVERSATION_CONTINUE_EVENT } from '../conversation-continue.js';
import { CALL_SEQUENCES, createCallAdapters } from './call-adapters.js';
import {
  DEFAULT_CALL_MACHINE_CONFIG,
  initialContext,
  reduce,
  type AgentState,
  type CallContext,
  type CallEffect,
  type CallEvent,
  type CallMachineConfig,
  type CallResult,
  type CallState,
  type MoodSignal,
} from './call-machine.js';
import {
  createConductor,
  type Beat,
  type ChannelAdapter,
  type Conductor,
  type ConductorClock,
  type ConductorPolicy,
} from './conductor.js';
import { createCharacterPolicy, type SoundSetting } from './conductor-policy.js';
import type { ChannelId, TraceEntry } from './conductor-trace.js';

const log = createLogger('CallOrchestrator');
const HANDOFF_TIMEOUT_MS = 20_000;

type EventBody = CallEvent extends infer E ? (E extends CallEvent ? Omit<E, 'attempt' | 'at'> : never) : never;

export interface CallOrchestratorDeps {
  readonly clock?: ConductorClock;
  readonly adapters?: Readonly<Partial<Record<ChannelId, ChannelAdapter>>>;
  readonly policy?: ConductorPolicy;
  readonly getConfig?: () => CallMachineConfig;
  readonly dispatchDomEvent?: (name: string) => void;
  readonly windowTarget?: EventTarget | null;
}

export interface CallOrchestrator {
  onCallTap(persona?: SpeakerId): CallResult;
  onConnectFailed(failure: ConnectFailureKind): CallResult;
  onAgentConnected(identity: string, room?: CueRoom | null): boolean;
  onAgentDisconnected(): boolean;
  onAgentLost(reason: string): CallResult;
  onCallDropped(reason?: string): CallResult;
  onConnectionState(state: ConnectionState): CallResult;
  onHangUp(): CallResult;
  onHandoffStart(to: SpeakerId, from: SpeakerId): CallResult;
  onHandoffSoftOpen(to: SpeakerId, from: SpeakerId): CallResult;
  onHandoffComplete(to: SpeakerId): CallResult;
  onHandoffFailed(rollbackTo?: SpeakerId): CallResult;
  onHandoffCancelled(): CallResult;
  onConversationEnd(reason: unknown): CallResult;
  onConversationContinue(reason: string): CallResult;
  onMood(signal: MoodSignal): CallResult;
  onDataMessage(message: DataMessage): void;
  attachRoom(room: CueRoom | null): void;
  beat(b: Beat): void;
  getState(): CallState;
  getContext(): CallContext;
  trace(): readonly TraceEntry[];
  isActive(): boolean;
  dispose(): void;
}

function browserClock(): ConductorClock {
  return {
    now: () => (typeof performance !== 'undefined' ? Math.round(performance.now()) : Date.now()),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  } catch {
    return false;
  }
}

function moodFromDataMessage(message: DataMessage): MoodSignal | null {
  if (message.type === 'crisis_detected') return 'crisis';
  if (message.type === 'emotional_intervention') return 'distress';
  if (message.type !== 'humanization_signal') return null;
  const signalType = message['signalType'];
  if (signalType === 'concern_detected') {
    return message['concernLevel'] === 'crisis' ? 'crisis' : 'concern';
  }
  if (signalType === 'emotional_trajectory') {
    const traj = message['emotionalTrajectory'];
    if (traj === 'escalating' || traj === 'volatile') return 'distress';
    if (traj === 'de_escalating') return 'positive';
  }
  return signalType === 'high_engagement' ? 'positive' : null;
}

function createCallTimers(clock: ConductorClock, onFire: (attempt: number, body: EventBody) => void) {
  let connectTimer: unknown = null;
  let arrivalTimer: unknown = null;
  let handoffTimer: unknown = null;
  const clear = (h: unknown): null => {
    if (h !== null) clock.clearTimeout(h);
    return null;
  };
  return {
    sync(next: CallContext, config: CallMachineConfig): void {
      connectTimer = clear(connectTimer);
      if (next.state === 'connecting' || next.state === 'connecting_slow') {
        const target = next.slowStage === 0 ? config.slowMs : next.slowStage === 1 ? config.verySlowMs : null;
        if (target !== null) {
          const wait = Math.max(0, target - (clock.now() - next.connectStartedAt));
          const attempt = next.attempt;
          connectTimer = clock.setTimeout(() => { connectTimer = null; onFire(attempt, { type: 'connect_tick' }); }, wait);
        }
      }
      if (next.state === 'arrival') {
        if (arrivalTimer === null) {
          const attempt = next.attempt;
          const ms = CALL_SEQUENCES.arrival_joined?.totalDuration ?? 1000;
          arrivalTimer = clock.setTimeout(() => { arrivalTimer = null; onFire(attempt, { type: 'arrival_done' }); }, ms);
        }
      } else {
        arrivalTimer = clear(arrivalTimer);
      }
      if (next.state === 'handoff_out' || next.state === 'handoff_in') {
        if (handoffTimer === null) {
          const attempt = next.attempt;
          handoffTimer = clock.setTimeout(() => { handoffTimer = null; onFire(attempt, { type: 'handoff_timeout' }); }, HANDOFF_TIMEOUT_MS);
        }
      } else {
        handoffTimer = clear(handoffTimer);
      }
    },
    clearAll(): void {
      connectTimer = clear(connectTimer);
      arrivalTimer = clear(arrivalTimer);
      handoffTimer = clear(handoffTimer);
    },
  };
}

export function createCallOrchestrator(deps: CallOrchestratorDeps = {}): CallOrchestrator {
  const clock = deps.clock ?? browserClock();
  const adapters = deps.adapters ?? createCallAdapters();
  const sound: SoundSetting = isSoundOn() ? 'full' : 'off';
  const policy =
    deps.policy ??
    createCharacterPolicy({ reducedMotion: prefersReducedMotion(), sound, reducedMotionTable: REDUCED_MOTION });
  const getConfig = deps.getConfig ?? (() => ({ ...DEFAULT_CALL_MACHINE_CONFIG, reconnectPromptOn: reconnectPromptOn() }));
  const dispatchDomEvent =
    deps.dispatchDomEvent ?? ((name: string) => { if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent(name)); });
  const windowTarget = deps.windowTarget !== undefined ? deps.windowTarget : typeof window !== 'undefined' ? window : null;

  const conductor: Conductor = createConductor({ adapters, clock, sequences: CALL_SEQUENCES, policy });
  let ctx: CallContext = initialContext();
  let disposed = false;
  let stopRoomWatch: (() => void) | null = null;
  let lastAgentState: AgentState | null = null;
  let lastUserSpeaking: boolean | null = null;

  const detachRoom = (): void => {
    stopRoomWatch?.();
    stopRoomWatch = null;
    lastAgentState = null;
    lastUserSpeaking = null;
  };

  const runEffects = (effects: readonly CallEffect[]): void => {
    for (const effect of effects) {
      if (effect.type === 'announce_connected') dispatchDomEvent('ferni:connected');
      else if (effect.type === 'announce_disconnected') dispatchDomEvent('ferni:disconnected');
    }
  };

  const timers = createCallTimers(clock, (attempt, body) => {
    if (!disposed && ctx.attempt === attempt) send(body);
  });

  function send(body: EventBody): CallResult {
    if (disposed) return { ctx, transition: null, effects: [], dropped: 'disposed' };
    const prev = ctx;
    const config = getConfig();
    const stamped = { ...body, attempt: ctx.attempt, at: clock.now() } as CallEvent;
    const result = reduce(ctx, stamped, config);
    ctx = result.ctx;
    if (result.dropped) {
      log.debug('Call event dropped', { event: body.type, reason: result.dropped });
      return result;
    }
    if (result.transition) {
      conductor.onTransition(result.transition, ctx);
      timers.sync(ctx, config);
      if (result.transition.to === 'ended' || result.transition.to === 'error') detachRoom();
    } else if (ctx !== prev) {
      conductor.onContext(ctx);
      if (ctx.slowStage !== prev.slowStage) timers.sync(ctx, config);
    }
    runEffects(result.effects);
    return result;
  }

  function attachRoom(room: CueRoom | null): void {
    detachRoom();
    if (!room || disposed) return;
    stopRoomWatch = watchSpeakerSignals(room, (signals) => {
      if (signals.agentState !== lastAgentState) {
        lastAgentState = signals.agentState;
        if (signals.agentState !== 'unknown') send({ type: 'agent_state', state: signals.agentState });
      }
      if (signals.userSpeaking !== lastUserSpeaking) {
        lastUserSpeaking = signals.userSpeaking;
        send({ type: 'user_vad', speaking: signals.userSpeaking });
      }
    });
  }

  const onContinueEvent = (event: Event): void => {
    const detail = (event as CustomEvent<{ reason?: string }>).detail;
    send({ type: 'conversation_continue', reason: detail?.reason ?? 'caller_spoke' });
  };
  windowTarget?.addEventListener(CONVERSATION_CONTINUE_EVENT, onContinueEvent);

  return {
    onCallTap(persona) { if (persona !== undefined) ctx = { ...ctx, persona }; return send({ type: 'call_tap' }); },
    onConnectFailed(failure) { return send({ type: 'connect_failed', failure }); },
    onAgentConnected(identity, room) {
      const wasArrived = ctx.arrived;
      send({ type: 'agent_connected', identity });
      if (room && !wasArrived) attachRoom(room);
      return conductor.active();
    },
    onAgentDisconnected() {
      const result = send({ type: 'agent_disconnected' });
      return conductor.active() && (result.transition !== null || ctx.state === 'ended');
    },
    onAgentLost(reason) { return send({ type: 'agent_lost', reason }); },
    onCallDropped(reason) { return send({ type: 'call_dropped', reason }); },
    onConnectionState(state) { return send({ type: 'connection_state', state }); },
    onHangUp() { return send({ type: 'hang_up' }); },
    onHandoffStart(to, from) { return send({ type: 'handoff_start', to, from }); },
    onHandoffSoftOpen(to, from) { return send({ type: 'handoff_soft_open', to, from }); },
    onHandoffComplete(to) { return send({ type: 'handoff_complete', to }); },
    onHandoffFailed(rollbackTo) { return send({ type: 'handoff_failed', rollbackTo }); },
    onHandoffCancelled() { return send({ type: 'handoff_cancelled' }); },
    onConversationEnd(reason) {
      return send({ type: 'conversation_end', reason: typeof reason === 'string' ? reason : 'unknown', planned: isPlannedGoodbye(reason) });
    },
    onConversationContinue(reason) { return send({ type: 'conversation_continue', reason }); },
    onMood(signal) { return send({ type: 'mood', signal }); },
    onDataMessage(message) {
      if (message.type === 'conversation_end') {
        const reason = typeof message['reason'] === 'string' ? message['reason'] : 'unknown';
        send({ type: 'conversation_end', reason, planned: isPlannedGoodbye(reason) });
        return;
      }
      const mood = moodFromDataMessage(message);
      if (mood) send({ type: 'mood', signal: mood });
      if (message.type === 'laughter_detected') conductor.beat({ kind: 'delight', size: 'small', reason: 'laughter' });
    },
    attachRoom,
    beat(b) { if (!disposed) conductor.beat(b); },
    getState: () => ctx.state,
    getContext: () => ctx,
    trace: () => conductor.trace(),
    isActive: () => !disposed && conductor.active(),
    dispose() {
      if (disposed) return;
      disposed = true;
      timers.clearAll();
      detachRoom();
      windowTarget?.removeEventListener(CONVERSATION_CONTINUE_EVENT, onContinueEvent);
      conductor.dispose();
    },
  };
}
