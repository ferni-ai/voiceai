/**
 * Per-Session Frontier v5 Rust Frame Hub.
 *
 * Fans each live `PerceptionFrameReport` from `session-gate.ts` into:
 * 1. Latest Rust turn-state (`hasTrailingInhale`, `vapEndProb`) for `PREEMPTIVE_SUBSECOND_BRIDGE`
 * 2. `BreathValleyBackchannelArbiter` (`RUST_BREATH_VALLEY_BACKCHANNEL`). It stays silent while
 *    the call has crisis risk (crisisRiskThisCall): no breath token over a crisis. With
 *    `LIVING_BACKCHANNEL_V2` on it draws from the call's valence pool (valenceOf).
 * 3. `AudioProsodySubtextTracker` (`AUDIO_DIRECT_PROSODY_VECTOR`)
 *
 * WeakMap-keyed on the LiveKit `AgentSession` object so teardown is leak-free.
 *
 * @module agents/multi-agent/frontier-v5-frame-hub
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { crisisRiskThisCall } from '../../services/safety/index.js';
import { HEAVY_LOOKBACK } from '../../speech/adaptive-ssml/index.js';
import type { PerceptionFrameReport } from '../../speech/turn-taking/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  AudioProsodySubtextTracker,
  audioDirectProsodyVectorOn,
  clearSessionProsodySubtext,
  recordSessionProsodySubtext,
} from './audio-prosody-subtext.js';
import { classifyBackchannelContext } from '../integrations/backchannel-context.js';
import { heavyCallSticky } from '../integrations/heavy-call-sticky.js';
import { callIsGrave } from '../integrations/presence-heavy.js';
import {
  BreathValleyBackchannelArbiter,
  rustBreathValleyBackchannelOn,
  type BreathValleyValence,
} from './breath-valley-backchannel.js';
import { queueSessionMicroBackchannel } from './duplex-living-dsp.js';
import { isVoiceprintNonOwnerActive } from './room-voiceprint-tracker.js';

const log = createLogger({ module: 'FrontierV5FrameHub' });

export interface RustTurnStateSnapshot {
  readonly hasTrailingInhale: boolean;
  readonly vapEndProb: number;
  readonly callerLaughterDetected: boolean;
}

interface SessionV5Hub {
  readonly sessionId: string;
  readonly env: Env;
  /** LIVING_BACKCHANNEL_V2: the caller's last HEAVY_LOOKBACK final turns and the turn in progress. */
  readonly callerTurns: string[];
  partial: string;
  readonly prosody: AudioProsodySubtextTracker | null;
  readonly breathValley: BreathValleyBackchannelArbiter | null;
  onBreathValleyFire?: (token: string, offsetMs: number) => void;
  onBreathValleyAbort?: () => void;
  hasTrailingInhale: boolean;
  vapEndProb: number;
  callerLaughterDetected: boolean;
}

const hubs = new WeakMap<object, SessionV5Hub>();

/** Attach Frontier v5 Rust frame consumers to a live session. */
export function attachFrontierV5FrameHub(params: {
  readonly session: object;
  readonly sessionId: string;
  readonly userId?: string;
  readonly personaId?: string;
  readonly onBreathValleyFire?: (token: string, offsetMs: number) => void;
  readonly env?: Env;
}): () => void {
  const env = params.env ?? process.env;
  const { session } = params;
  const hub: SessionV5Hub = {
    sessionId: params.sessionId,
    env,
    callerTurns: [],
    partial: '',
    prosody: audioDirectProsodyVectorOn(env) ? new AudioProsodySubtextTracker(params.userId) : null,
    breathValley: rustBreathValleyBackchannelOn(env)
      ? new BreathValleyBackchannelArbiter(params.personaId ?? 'ferni', {
          env,
          valenceOf: () => valenceOf(hub, session),
        })
      : null,
    onBreathValleyFire: params.onBreathValleyFire,
    hasTrailingInhale: false,
    vapEndProb: 0,
    callerLaughterDetected: false,
  };
  hubs.set(params.session, hub);
  return () => {
    hubs.delete(params.session);
    clearSessionProsodySubtext(params.sessionId);
  };
}

/**
 * The breath valley's pool, read as the live backchannels read it
 * (live-backchanneling-integration.ts): heavy on crisis risk or hard news in the caller's last
 * turns or the turn in progress (callIsGrave), or a call that has had a hard moment
 * (heavyCallSticky); warm at a tender turn; neutral otherwise.
 */
function valenceOf(hub: SessionV5Hub, session: object): BreathValleyValence {
  const latest = [...hub.callerTurns, hub.partial].filter((t) => t !== '');
  if (callIsGrave(hub.sessionId, latest) || heavyCallSticky(session, hub.env)) return 'heavy';
  const last = latest.at(-1);
  return last !== undefined && classifyBackchannelContext(last) === 'tender' ? 'warm' : 'neutral';
}

const livingV2 = (hub: SessionV5Hub): boolean => flagOn('LIVING_BACKCHANNEL_V2', hub.env);

/** Bind the live reaction clip player so breath-valley fires play real side-track audio. */
export function bindBreathValleyClipPlayer(
  session: object,
  playClip: (text: string) => boolean,
  cancelClip?: () => void
): void {
  const hub = hubs.get(session);
  if (!hub) return;
  hub.onBreathValleyFire = (token) => {
    playClip(token);
  };
  hub.onBreathValleyAbort = cancelClip;
}

/** Feed one live Rust perception frame into the session's v5 hub (called per 10-20 ms frame). */
export function feedFrontierV5Frame(
  session: object,
  report: PerceptionFrameReport | null,
  vapEndProb: number,
  agentSpeaking: boolean,
  nowMs: number
): void {
  const hub = hubs.get(session);
  if (!hub || !report) return;

  hub.hasTrailingInhale = report.hasTrailingInhale;
  hub.vapEndProb = vapEndProb;
  if (report.sceneEvent?.kind === 'laughter_burst') {
    hub.callerLaughterDetected = true;
  }

  hub.prosody?.observeReport(report);

  if (hub.breathValley) feedBreathValley(hub, hub.breathValley, report, agentSpeaking, nowMs);
}

function feedBreathValley(
  hub: SessionV5Hub,
  arbiter: BreathValleyBackchannelArbiter,
  report: PerceptionFrameReport,
  agentSpeaking: boolean,
  nowMs: number
): void {
  // Keyed on the id the crisis gate notes risk under. A token armed before the read never
  // fires; the cooldown since the last token stays.
  if (crisisRiskThisCall(hub.sessionId)) {
    arbiter.clearPending();
    return;
  }
  const { vapEndProb } = hub;
  const decision = arbiter.observeFrame({ report, nowMs, agentSpeaking, vapEndProb });
  if (decision.action === 'fire' && decision.token !== null) {
    log.debug(
      { sessionId: hub.sessionId, token: decision.token, offsetMs: decision.valleyOffsetMs },
      'RUST_BREATH_VALLEY_BC_FIRE'
    );
    if (hub.onBreathValleyFire) {
      hub.onBreathValleyFire(decision.token, decision.valleyOffsetMs ?? 0);
    } else {
      const lower = decision.token.toLowerCase();
      const kind = lower.includes('oh') ? 'oh' : lower.includes('yeah') ? 'yeah' : 'mhm';
      queueSessionMicroBackchannel(hub.sessionId, kind);
    }
  } else if (decision.action === 'abort_resumed') {
    hub.onBreathValleyAbort?.();
  }
}

/** Read latest Rust turn state for `PREEMPTIVE_SUBSECOND_BRIDGE` and micro-speech mood. */
export function getSessionRustTurnState(session: object): RustTurnStateSnapshot {
  const hub = hubs.get(session);
  if (!hub) {
    return { hasTrailingInhale: false, vapEndProb: 0, callerLaughterDetected: false };
  }
  return {
    hasTrailingInhale: hub.hasTrailingInhale,
    vapEndProb: hub.vapEndProb,
    callerLaughterDetected: hub.callerLaughterDetected,
  };
}

/** Commit the turn's Rust prosody subtext profile into `caller-turn.ts` and reset turn accumulators. */
export function commitSessionProsodyTurn(
  session: object,
  transcript: string,
  env: Env = process.env
): void {
  const hub = hubs.get(session);
  if (!hub) return;
  const skipPersonalBaseline = isVoiceprintNonOwnerActive(hub.sessionId);
  const profile = hub.prosody?.summarize(transcript, env, skipPersonalBaseline) ?? null;
  if (profile && profile.label !== 'neutral') {
    recordSessionProsodySubtext(hub.sessionId, profile.summary);
  }
  hub.prosody?.resetTurn();
  hub.callerLaughterDetected = false;
  if (livingV2(hub)) {
    hub.callerTurns.push(transcript);
    hub.callerTurns.splice(0, hub.callerTurns.length - HEAVY_LOOKBACK);
    hub.partial = '';
  }
}

/** The caller's turn so far (an interim transcript), for the breath valley's valence. */
export function noteSessionCallerPartial(session: object, transcript: string): void {
  const hub = hubs.get(session);
  if (hub && livingV2(hub)) hub.partial = transcript;
}
