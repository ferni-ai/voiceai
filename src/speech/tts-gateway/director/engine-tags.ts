/**
 * Reading and composing the inline prosody tags on a TTS push (split out of
 * engine.ts, which is over its size limit): the leading speed/volume/emotion
 * tags, and the Director's reply speed and volume applied on top of them.
 *
 * @module speech/tts-gateway/director/engine-tags
 */

import type { SSMLProsodyConfig } from '../types.js';

/** Leading inline tags continuation-tts puts on a push. */
const LEAD_TAGS = /^((?:\s*<(?:speed|volume|emotion)\b[^>]*\/>)*)([\s\S]*)$/;
export const SPEED_TAG = /<speed\s+ratio="([\d.]+)"\s*\/>/;
export const VOLUME_TAG = /<volume\s+ratio="([\d.]+)"\s*\/>/;
const EMOTION_TAG = /<emotion\s+value="([a-z_]+)"\s*\/>/;
/** Any emotion tag, anywhere in a push: stripped after the opening when emotion is live. */
export const ANY_EMOTION_TAG = /<\/?emotion\b[^>]*>/gi;
/**
 * The tags a PVC ignores, stripped from each push for one. <volume> stays: a
 * PVC honors it (voice-capabilities.ts), and it is how a reply restarts
 * softly after the caller interrupts.
 */
export const PROSODY_TAG = /<\/?(?:speed|emotion)\b[^>]*>/gi;
const VOLUME_TAGS = /<volume\s+ratio="[\d.]+"\s*\/>/g;

/** Only the volume tags of a run of leading tags. */
export function volumeOnly(tags: string): string {
  return (tags.match(VOLUME_TAGS) ?? []).join('');
}
/** Cartesia's accepted speed range (providers/cartesia.ts prosodyTags). */
const MIN_RATIO = 0.6;
const MAX_RATIO = 1.5;

export function parseLead(push: string): {
  tags: string;
  body: string;
  prosody: SSMLProsodyConfig;
} {
  const [, tags = '', body = ''] = LEAD_TAGS.exec(push) ?? [];
  const prosody: SSMLProsodyConfig = {};
  const speed = SPEED_TAG.exec(tags);
  const volume = VOLUME_TAG.exec(tags);
  const emotion = EMOTION_TAG.exec(tags);
  if (speed) prosody.speed = Number(speed[1]);
  if (volume) prosody.volume = Number(volume[1]);
  if (emotion) prosody.emotion = emotion[1];
  return { tags, body: body.trim(), prosody };
}

export const wordCount = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/**
 * The Director's reply speed applied ON TOP of whatever speed the push already
 * asks for (a soft start, or per-sentence pace matching from continuation-tts):
 * multiplied, never substituted, inside Cartesia's range.
 */
export function composeSpeed(incoming: number, reply: number): number {
  const ratio = Math.min(MAX_RATIO, Math.max(MIN_RATIO, incoming * reply));
  return Math.round(ratio * 100) / 100;
}

/** An incoming volume (a soft start) scaled by the reply's attuned one, inside Cartesia's 0.5-2. */
export function composeVolume(incoming: number, reply: number): number {
  return Math.round(Math.min(2, Math.max(0.5, incoming * reply)) * 100) / 100;
}

/**
 * Tags on a push after the opening. A speed there (continuation-tts's reset
 * after a soft start, or per-sentence pace matching) is composed with the
 * reply's speed, not replaced; with the emotion lever live, a later emotion
 * is dropped so one emotion holds for the whole reply (review H1). `reply` is
 * the pace this push is spoken at: the reply's, or a heavy reply's eased step
 * (key-phrase.ts).
 */
export function laterTags(
  original: string,
  lead: SSMLProsodyConfig,
  reply: { speed: number; volume: number },
  live: { pacing: boolean; emotion: boolean }
): string {
  let tags = original;
  if (live.pacing && lead.speed !== undefined) {
    tags = tags.replace(SPEED_TAG, `<speed ratio="${composeSpeed(lead.speed, reply.speed)}"/>`);
  }
  if (reply.volume !== 1 && lead.volume !== undefined) {
    tags = tags.replace(
      VOLUME_TAG,
      `<volume ratio="${composeVolume(lead.volume, reply.volume)}"/>`
    );
  }
  if (live.emotion) tags = tags.replace(ANY_EMOTION_TAG, '');
  return tags;
}

const POST_LAUGH_WARMTH_TAGS = '<emotion value="happy"/><speed ratio="1.04"/>';

function applyPostLaughWarmth(piece: string, pvc: boolean): string {
  if (pvc) return piece.replace(PROSODY_TAG, '');
  const match = LEAD_TAGS.exec(piece);
  const lead = match?.[1] ?? '';
  const rest = match?.[2] ?? piece;
  return `${POST_LAUGH_WARMTH_TAGS}${volumeOnly(lead)}${rest}`;
}

function relaxPostLaughWarmth(piece: string, baselineSpeed: number): string {
  const match = LEAD_TAGS.exec(piece);
  const lead = match?.[1] ?? '';
  if (SPEED_TAG.test(lead)) return piece;
  const speed = Math.round(Math.min(MAX_RATIO, Math.max(MIN_RATIO, baselineSpeed)) * 100) / 100;
  return `<speed ratio="${speed}"/>${piece}`;
}

/**
 * Instance-scoped single-push `postLaughWarmth` transform for a live reply.
 * Instant clones receive `<emotion value="happy"/><speed ratio="1.04"/>` on
 * push 1 and relax immediately to baseline speed on push 2; PVCs receive a
 * clean warm onset with zero `<speed>` or `<emotion>` tags.
 */
export function createPostLaughWarmth(
  enabled: boolean,
  pvc: boolean
): (piece: string, baselineSpeed: number) => string {
  if (!enabled) return (piece) => piece;
  let stage: 0 | 1 | 2 = 1;
  return (piece, baselineSpeed) => {
    if (stage === 1) {
      stage = pvc ? 0 : 2;
      return applyPostLaughWarmth(piece, pvc);
    }
    if (stage === 2) {
      stage = 0;
      return relaxPostLaughWarmth(piece, baselineSpeed);
    }
    return piece;
  };
}
