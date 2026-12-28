/**
 * Live browser channel adapters for the call conductor.
 *
 * Each of the seven channels (`face`, `body`, `glow`, `colour`, `caption`,
 * `sound`, `haptic`) has one writer here so call states and moments never
 * fight over the DOM, audio, or haptics.
 *
 * @module app/call/call-adapters
 */

import { DURATION, EASING, safeAnimate } from '../../config/animation-constants.js';
import { ferni } from '../../eq/index.js';
import { delightService, type HapticStyle } from '../../services/delight.service.js';
import type { VoiceEmotion } from '../../types/events.js';
import {
  EMOTIONAL_EXPRESSIONS,
  ferniExpressions,
  type EmotionalExpression,
} from '../../ui/ferni-expressions.ui.js';
import { messageUI } from '../../ui/message.ui.js';
import { soundUI } from '../../ui/sound.ui.js';
import { waveformUI } from '../../ui/waveform.ui.js';
import { createLogger } from '../../utils/logger.js';
import { playEndSound } from '../call-end-paths.js';
import type { ChannelAdapter, ChannelCommand } from './conductor.js';
import type { ChannelId } from './conductor-trace.js';

export { CALL_SEQUENCES } from './call-sequences.js';

const log = createLogger('CallAdapters');

const VOICE_EMOTIONS: ReadonlySet<VoiceEmotion> = new Set([
  'neutral',
  'happy',
  'sad',
  'anxious',
  'excited',
  'frustrated',
  'calm',
]);
const EXPRESSION_SET: ReadonlySet<string> = new Set(EMOTIONAL_EXPRESSIONS);
const EXPRESSION_ALIASES: Readonly<Record<string, EmotionalExpression>> = {
  resting: 'neutral',
  listening: 'attentive',
  speaking: 'neutral',
  calm: 'present',
  warm: 'warm',
};
const MICRO_EXPRESSIONS: ReadonlySet<string> = new Set([
  'recognition',
  'concern_flash',
  'delight_flash',
  'warmth_pulse',
  'interest_flash',
  'noticing',
  'protective',
  'curious_lean',
  'memory_spark',
]);
const HAPTIC_MAP: Readonly<Record<string, HapticStyle>> = {
  tap: 'light',
  softTap: 'light',
  soft: 'light',
  gentle: 'light',
  light: 'light',
  medium: 'medium',
  heavy: 'heavy',
  success: 'success',
  celebration: 'success',
  warmWelcome: 'medium',
  personaSignature: 'light',
};
const EASING_MAP: Readonly<Record<string, string>> = {
  spring: EASING.SPRING,
  springGentle: EASING.SPRING_GENTLE,
  gentle: EASING.GENTLE,
  standard: EASING.STANDARD,
  expoOut: EASING.EXPO_OUT,
  anticipate: EASING.ANTICIPATE,
};

function isVoiceEmotion(value: unknown): value is VoiceEmotion {
  return typeof value === 'string' && VOICE_EMOTIONS.has(value as VoiceEmotion);
}

function resolveExpression(raw: unknown): EmotionalExpression | null {
  if (typeof raw !== 'string') return null;
  if (EXPRESSION_SET.has(raw)) return raw as EmotionalExpression;
  return EXPRESSION_ALIASES[raw] ?? null;
}

function toKeyframes(params: Readonly<Record<string, unknown>> | undefined): Keyframe[] | null {
  if (!params) return null;
  const arr = (k: string): unknown[] | null =>
    Array.isArray(params[k]) ? (params[k] as unknown[]) : null;
  const keys = ['opacity', 'translateY', 'scale', 'scaleX', 'scaleY'] as const;
  const cols = keys.map(arr);
  const steps = Math.max(0, ...cols.map((a) => a?.length ?? 0));
  if (steps === 0) return null;
  const pick = (a: unknown[] | null | undefined, i: number): unknown =>
    a ? a[Math.min(i, a.length - 1)] : undefined;
  const frames: Keyframe[] = [];
  for (let i = 0; i < steps; i++) {
    const frame: Keyframe = {};
    const op = pick(cols[0], i);
    if (typeof op === 'number') frame.opacity = op;
    const t: string[] = [];
    const ty = pick(cols[1], i);
    const sc = pick(cols[2], i);
    const sx = pick(cols[3], i);
    const sy = pick(cols[4], i);
    if (typeof ty === 'number') t.push(`translateY(${ty}px)`);
    if (typeof sc === 'number') t.push(`scale(${sc})`);
    if (typeof sx === 'number') t.push(`scaleX(${sx})`);
    if (typeof sy === 'number') t.push(`scaleY(${sy})`);
    if (t.length > 0) frame.transform = t.join(' ');
    frames.push(frame);
  }
  return frames;
}

function finishAnimation(anim: Animation | null): void {
  if (!anim) return;
  try {
    anim.finish();
  } catch {
    anim.cancel();
  }
}

function animateElement(
  el: HTMLElement | null,
  cmd: ChannelCommand,
  signal: AbortSignal,
  track: (anim: Animation | null) => void
): Promise<void> {
  const frames = el && !signal.aborted ? toKeyframes(cmd.params) : null;
  if (!el || !frames) return Promise.resolve();
  const anim = safeAnimate(el, frames, {
    duration: Math.max(0, cmd.durationMs),
    easing: (cmd.easing && EASING_MAP[cmd.easing]) ?? EASING.GENTLE,
    fill: 'forwards',
  });
  if (!anim) return Promise.resolve();
  track(anim);
  return new Promise<void>((resolve) => {
    const done = (): void => {
      track(null);
      resolve();
    };
    const onAbort = (): void => {
      finishAnimation(anim);
      done();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    anim.finished
      .then(() => {
        signal.removeEventListener('abort', onAbort);
        try {
          if (el.isConnected && typeof anim.commitStyles === 'function') anim.commitStyles();
        } catch {
          // Element detached or style cannot be committed
        }
        anim.cancel();
        done();
      })
      .catch(() => {
        signal.removeEventListener('abort', onAbort);
        done();
      });
  });
}

function createFaceAdapter(): ChannelAdapter {
  let lastFace: EmotionalExpression | null = null;
  return {
    id: 'face',
    mount: () => typeof document !== 'undefined',
    play(cmd) {
      if (cmd.action === 'micro') {
        const raw = cmd.params?.expression;
        if (typeof raw === 'string' && MICRO_EXPRESSIONS.has(raw)) ferni.playMicroExpression(raw);
        return Promise.resolve();
      }
      const expr = resolveExpression(cmd.params?.expression);
      if (expr) {
        lastFace = expr;
        const hold = typeof cmd.params?.holdMs === 'number' ? cmd.params.holdMs : 0;
        ferniExpressions.setExpression(
          expr,
          cmd.durationMs > 0 ? cmd.durationMs : DURATION.SLOW,
          hold
        );
      }
      return Promise.resolve();
    },
    settle() {
      if (lastFace) ferniExpressions.setExpression(lastFace, DURATION.FAST, 0);
    },
  };
}

function createMotionAdapter(id: 'body' | 'glow', getEl: () => HTMLElement | null): ChannelAdapter {
  let anim: Animation | null = null;
  return {
    id,
    mount: () => getEl() !== null,
    play(cmd, signal) {
      return animateElement(getEl(), cmd, signal, (next) => {
        anim = next;
      });
    },
    settle() {
      finishAnimation(anim);
      anim = null;
    },
  };
}

function createColourAdapter(): ChannelAdapter {
  return {
    id: 'colour',
    mount: () => typeof document !== 'undefined',
    play(cmd) {
      const emotion = cmd.params?.emotion;
      if (isVoiceEmotion(emotion)) {
        waveformUI.setEmotion(
          emotion,
          typeof cmd.params?.intensity === 'number' ? cmd.params.intensity : 0.7
        );
      }
      return Promise.resolve();
    },
    settle() {
      /* Colour stays at its settled emotion rather than snapping back. */
    },
  };
}

function createCaptionAdapter(): ChannelAdapter {
  return {
    id: 'caption',
    mount: () => typeof document !== 'undefined',
    play(cmd) {
      const text = cmd.params?.text;
      if (typeof text !== 'string') return Promise.resolve();
      if (text === '') messageUI.clear();
      else messageUI.show(text, 'info', cmd.durationMs > 0 ? cmd.durationMs : 3000);
      return Promise.resolve();
    },
    settle() {
      /* Captions expire on their own duration. */
    },
  };
}

function createSoundAdapter(): ChannelAdapter {
  return {
    id: 'sound',
    mount: () => true,
    play(cmd) {
      if (cmd.action !== 'play') return Promise.resolve();
      const rawTrack = cmd.params?.track;
      const track = typeof rawTrack === 'string' ? rawTrack : '';
      try {
        if (track === 'system.connectionSuccess') soundUI.play('enter', 'arrival');
        else if (track === 'system.sessionEnd') playEndSound('goodbye');
        else if (track === 'system.recovered') soundUI.play('success');
        else if (track.startsWith('persona.')) soundUI.play('switch', 'handoff');
        else if (track.startsWith('celebration.')) soundUI.play('celebrate');
      } catch (error) {
        log.debug('Conductor sound play skipped', { track, error: String(error) });
      }
      return Promise.resolve();
    },
    settle() {
      /* Short earcons finish naturally. */
    },
  };
}

function createHapticAdapter(): ChannelAdapter {
  return {
    id: 'haptic',
    mount: () => true,
    play(cmd) {
      const raw = typeof cmd.params?.pattern === 'string' ? cmd.params.pattern : cmd.action;
      delightService.haptic(HAPTIC_MAP[raw] ?? 'light');
      return Promise.resolve();
    },
    settle() {
      /* Haptics are fire-and-forget. */
    },
  };
}

export function createCallAdapters(): Readonly<Record<ChannelId, ChannelAdapter>> {
  const avatarEl = (): HTMLElement | null =>
    typeof document !== 'undefined'
      ? (document.getElementById('ferniAvatar') ??
        document.querySelector<HTMLElement>('.avatar-container'))
      : null;
  const glowEl = (): HTMLElement | null =>
    typeof document !== 'undefined'
      ? (document.querySelector<HTMLElement>('.avatar-glow-layer') ??
        document.getElementById('ferniAvatar'))
      : null;

  return {
    face: createFaceAdapter(),
    body: createMotionAdapter('body', avatarEl),
    glow: createMotionAdapter('glow', glowEl),
    colour: createColourAdapter(),
    caption: createCaptionAdapter(),
    sound: createSoundAdapter(),
    haptic: createHapticAdapter(),
  };
}
