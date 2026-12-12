/**
 * Which presence tune played on the quiet-window path (voiced-presence.ts),
 * as an id that can be kept and played again (NAMED_TUNE, tune-state.ts).
 * No new audio: `whistle:<file>` is a recorded whistle (presence-clips.ts),
 * `take:<category>:<index>` one of Ferni's own voiced hums.
 *
 * With `PERSONA_SIGNATURE_QUIRKS=on`, also gates the real human-hummed 4-note
 * Ferni motif (`C4-D4-G4-E4`, `-20 dBFS`, max 1 per 10 calls) and organic
 * voice-rendered persona thinking textures (zero synthetic oscillator/beep paths).
 *
 * @module agents/integrations/presence-tune
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  FERNI_MOTIF_SPEC,
  PERSONA_THINKING_TEXTURES,
  VOICED_TAKES,
  type FerniMotifSpec,
  type PersonaThinkingTexture,
  type VoicedCategory,
} from '../shared/reaction-clips.js';
import { presenceClipName, presenceClipNamed } from './presence-clips.js';
import {
  applySpokenPlayfulnessOverride,
  DEFAULT_PLAYFULNESS_LEVEL,
  detectSpokenPlayfulnessOverride,
  quirksAllowed,
  type PlayfulGateSnapshot,
  type PlayfulnessLevel,
  type QuirkGateOptions,
} from './quirk-gate.js';

const PRESENCE_QUIRK_GATE_OPTIONS: QuirkGateOptions = {
  minPlayfulness: 'subtle',
};

const log = createLogger({ module: 'PresenceTune' });

export const recordedWhistleId = (pcm: ArrayBuffer): string | null => {
  const file = presenceClipName(pcm);
  return file ? `whistle:${file}` : null;
};

export const takeTuneId = (category: VoicedCategory, index: number): string =>
  `take:${category}:${index}`;

/** By prefix: "whistle:people-human-happy-whistle..." has "hum" in it. */
export const tuneKind = (id: string): 'whistle' | 'hum' =>
  id.startsWith('whistle:') ? 'whistle' : 'hum';

export function personaSignatureQuirksEnabled(env: Env = process.env): boolean {
  return flagOn('PERSONA_SIGNATURE_QUIRKS', env);
}

/** What to play for a kept tune id, with its log label; null if it isn't available. */
export function tuneAudio(
  id: string,
  getTake: (text: string) => ArrayBuffer | null,
  env: Env = process.env
): { pcm: ArrayBuffer; label: string } | null {
  const [kind, a = '', b] = id.split(':');
  if (kind === 'whistle') {
    const pcm = presenceClipNamed('whistles', a);
    return pcm ? { pcm, label: `recorded-whistle:${a}` } : null;
  }
  if (kind === 'motif' && a === FERNI_MOTIF_SPEC.id) {
    if (!personaSignatureQuirksEnabled(env)) return null;
    const pcm = getTake(FERNI_MOTIF_SPEC.voicedTranscript);
    return pcm ? { pcm, label: FERNI_MOTIF_SPEC.voicedTranscript } : null;
  }
  const text = kind === 'take' ? VOICED_TAKES[a as VoicedCategory]?.[Number(b)] : undefined;
  const pcm = text ? getTake(text) : null;
  return pcm && text ? { pcm, label: text } : null;
}

/**
 * Optional caller-scoped scarcity state port for the 4-note Ferni motif and
 * persona thinking textures (zero module-level mutable state).
 */
export interface MotifScarcityPort {
  readonly getCallCount: () => number;
  readonly setCallCount: (count: number) => void;
  readonly getLastMotifCall: () => number | null;
  readonly setLastMotifCall: (callNumber: number) => void;
  readonly getLastTextureCall: (personaId: string) => number | null;
  readonly setLastTextureCall: (personaId: string, callNumber: number) => void;
}

export interface SignaturePresenceResult {
  readonly played: boolean;
  readonly kind: 'ferni_motif' | 'persona_thinking_texture' | 'none';
  readonly reason:
    'ok' | 'disabled' | 'gate_blocked' | 'scarcity_cap' | 'persona_mismatch' | 'asset_missing';
  readonly pcm: ArrayBuffer | null;
  readonly label: string | null;
  readonly tuneId: string | null;
  readonly renderSource:
    FerniMotifSpec['renderSource'] | PersonaThinkingTexture['renderSource'] | null;
  readonly notes?: FerniMotifSpec['notes'];
  readonly targetRmsDbfs?: number;
}

export interface PresenceSignatureSelector {
  readonly beginCall: () => number;
  readonly selectMotif: (req: {
    readonly personaId: string;
    readonly snapshot: PlayfulGateSnapshot | null | undefined;
    readonly getTake: (text: string) => ArrayBuffer | null;
    readonly lastUserUtterance?: string;
    readonly env?: Env;
  }) => SignaturePresenceResult;
  readonly selectThinkingTexture: (req: {
    readonly personaId: string;
    readonly snapshot: PlayfulGateSnapshot | null | undefined;
    readonly getTake: (text: string) => ArrayBuffer | null;
    readonly lastUserUtterance?: string;
    readonly rng?: () => number;
    readonly env?: Env;
  }) => SignaturePresenceResult;
}

const NO_RESULT = (reason: SignaturePresenceResult['reason']): SignaturePresenceResult => ({
  played: false,
  kind: 'none',
  reason,
  pcm: null,
  label: null,
  tuneId: null,
  renderSource: null,
});

function createInInstancePort(): MotifScarcityPort {
  let callCount = 0;
  let lastMotifCall: number | null = null;
  const lastTextureCalls = new Map<string, number>();
  return {
    getCallCount: () => callCount,
    setCallCount: (count) => {
      callCount = count;
    },
    getLastMotifCall: () => lastMotifCall,
    setLastMotifCall: (callNumber) => {
      lastMotifCall = callNumber;
    },
    getLastTextureCall: (personaId) => lastTextureCalls.get(personaId) ?? null,
    setLastTextureCall: (personaId, callNumber) => {
      lastTextureCalls.set(personaId, callNumber);
    },
  };
}

function activeCallOf(port: MotifScarcityPort): number {
  const current = port.getCallCount();
  if (current > 0) return current;
  port.setCallCount(1);
  return 1;
}

function effectiveGateSnapshot(
  snapshot: PlayfulGateSnapshot | null | undefined,
  lastUserUtterance?: string
): PlayfulGateSnapshot | null {
  if (!snapshot) return null;
  const spokenOverride: PlayfulnessLevel | null =
    detectSpokenPlayfulnessOverride(lastUserUtterance);
  if (spokenOverride === 'quiet') {
    return applySpokenPlayfulnessOverride(snapshot, lastUserUtterance);
  }
  const level: PlayfulnessLevel = snapshot.sessionPlayfulness ?? DEFAULT_PLAYFULNESS_LEVEL;
  return { ...snapshot, sessionPlayfulness: level };
}

function selectMotifWithPort(
  port: MotifScarcityPort,
  req: Parameters<PresenceSignatureSelector['selectMotif']>[0]
): SignaturePresenceResult {
  const { personaId, snapshot, getTake, lastUserUtterance, env = process.env } = req;
  if (!personaSignatureQuirksEnabled(env)) return NO_RESULT('disabled');
  if (
    !quirksAllowed(effectiveGateSnapshot(snapshot, lastUserUtterance), PRESENCE_QUIRK_GATE_OPTIONS)
  ) {
    return NO_RESULT('gate_blocked');
  }
  if (personaId !== 'ferni') return NO_RESULT('persona_mismatch');

  const callNum = activeCallOf(port);
  const last = port.getLastMotifCall();
  if (last !== null && callNum - last < FERNI_MOTIF_SPEC.maxCallsInterval) {
    return NO_RESULT('scarcity_cap');
  }

  const pcm = getTake(FERNI_MOTIF_SPEC.voicedTranscript);
  if (!pcm || pcm.byteLength === 0) return NO_RESULT('asset_missing');

  port.setLastMotifCall(callNum);
  log.info(
    {
      motifId: FERNI_MOTIF_SPEC.id,
      renderSource: FERNI_MOTIF_SPEC.renderSource,
      targetRmsDbfs: FERNI_MOTIF_SPEC.targetRmsDbfs,
    },
    'PRESENCE_FERNI_MOTIF_SELECTED'
  );
  return {
    played: true,
    kind: 'ferni_motif',
    reason: 'ok',
    pcm,
    label: FERNI_MOTIF_SPEC.voicedTranscript,
    tuneId: `motif:${FERNI_MOTIF_SPEC.id}`,
    renderSource: FERNI_MOTIF_SPEC.renderSource,
    notes: FERNI_MOTIF_SPEC.notes,
    targetRmsDbfs: FERNI_MOTIF_SPEC.targetRmsDbfs,
  };
}

function selectTextureWithPort(
  port: MotifScarcityPort,
  req: Parameters<PresenceSignatureSelector['selectThinkingTexture']>[0]
): SignaturePresenceResult {
  const {
    personaId,
    snapshot,
    getTake,
    lastUserUtterance,
    rng = Math.random,
    env = process.env,
  } = req;
  if (!personaSignatureQuirksEnabled(env)) return NO_RESULT('disabled');
  if (
    !quirksAllowed(effectiveGateSnapshot(snapshot, lastUserUtterance), PRESENCE_QUIRK_GATE_OPTIONS)
  ) {
    return NO_RESULT('gate_blocked');
  }

  const texture: PersonaThinkingTexture | undefined = PERSONA_THINKING_TEXTURES[personaId];
  if (texture === undefined) return NO_RESULT('persona_mismatch');

  const callNum = activeCallOf(port);
  const last = port.getLastTextureCall(personaId);
  if (last !== null && callNum - last < texture.maxCallsInterval) {
    return NO_RESULT('scarcity_cap');
  }

  const ready = texture.takes
    .map((text, index) => ({ text, index, pcm: getTake(text) }))
    .filter((item): item is { text: string; index: number; pcm: ArrayBuffer } => {
      return item.pcm !== null && item.pcm.byteLength > 0;
    });
  if (ready.length === 0) return NO_RESULT('asset_missing');

  const chosen = ready[Math.floor(rng() * ready.length)] ?? ready[0];
  port.setLastTextureCall(personaId, callNum);
  log.debug(
    {
      personaId,
      renderSource: texture.renderSource,
      takeIndex: chosen.index,
      targetRmsDbfs: texture.targetRmsDbfs,
    },
    'PRESENCE_THINKING_TEXTURE_SELECTED'
  );
  return {
    played: true,
    kind: 'persona_thinking_texture',
    reason: 'ok',
    pcm: chosen.pcm,
    label: chosen.text,
    tuneId: `texture:${personaId}:${chosen.index}`,
    renderSource: texture.renderSource,
    targetRmsDbfs: texture.targetRmsDbfs,
  };
}

/**
 * Instance-scoped selector enforcing the real 4-note Ferni motif scarcity cap
 * (max 1 per 10 calls, `-20 dBFS`, human-hummed voice asset only) and organic
 * voice-rendered persona thinking textures (max 1 per 5 calls, zero beeps).
 */
export function createPresenceSignatureSelector(
  port: MotifScarcityPort = createInInstancePort()
): PresenceSignatureSelector {
  return {
    beginCall(): number {
      const next = port.getCallCount() + 1;
      port.setCallCount(next);
      return next;
    },
    selectMotif: (req) => selectMotifWithPort(port, req),
    selectThinkingTexture: (req) => selectTextureWithPort(port, req),
  };
}
