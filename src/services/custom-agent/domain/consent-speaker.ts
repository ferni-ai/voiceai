/**
 * Whether voice samples come from the person who read the consent. Pure.
 *
 * A passing consent reading keeps a speaker print of the reader. Samples are cloned
 * only when their print matches it, so a consent read by one person can't release a
 * clone of another's voice. Only neural (ECAPA-TDNN) prints count: DSP voice features
 * don't separate speakers (services/voice/voice-match-trust.ts).
 *
 * @module services/custom-agent/domain/consent-speaker
 */

/** A speaker embedding of one recording: a unit vector and the method that made it. */
export interface SpeakerPrint {
  vector: number[];
  method: 'neural' | 'dsp';
}

/**
 * Cosine at or above which two recordings count as the same speaker. Above the
 * enrollment floor (0.5) and below its default (0.7), because the consent and the
 * samples are separate recordings of different text; calibrate on dev before prod.
 */
const CONSENT_SPEAKER_MATCH = 0.6;

export type SpeakerRefusal = 'speaker_check_unavailable' | 'speaker_mismatch';

function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
}

/** A print that can identify a speaker: neural, with a vector. */
export function isUsablePrint(print: SpeakerPrint | null | undefined): print is SpeakerPrint {
  return print?.method === 'neural' && print.vector.length > 0;
}

/**
 * Why samples with `sample` print can't be recorded under a consent whose reading had
 * `reader` print, or null when they match. A missing or non-neural print on either side
 * refuses: no print, no proof of who is speaking.
 */
function speakerRefusal(
  reader: SpeakerPrint | null | undefined,
  sample: SpeakerPrint | null | undefined,
  threshold = CONSENT_SPEAKER_MATCH
): SpeakerRefusal | null {
  if (!isUsablePrint(reader) || !isUsablePrint(sample)) return 'speaker_check_unavailable';
  if (reader.vector.length !== sample.vector.length) return 'speaker_check_unavailable';
  return cosine(reader.vector, sample.vector) >= threshold ? null : 'speaker_mismatch';
}

/**
 * Why samples whose voiced windows have `samples` prints can't be recorded under a consent
 * read with `reader` print, or null when every window matches. The whole upload is cloned,
 * so every window must be the reader: a matching start can't carry another voice after it.
 * No windows (null or empty) refuses.
 */
export function samplesRefusal(
  reader: SpeakerPrint | null | undefined,
  samples: readonly SpeakerPrint[] | null,
  threshold = CONSENT_SPEAKER_MATCH
): SpeakerRefusal | null {
  if (!samples || samples.length === 0) return 'speaker_check_unavailable';
  for (const sample of samples) {
    const refusal = speakerRefusal(reader, sample, threshold);
    if (refusal) return refusal;
  }
  return null;
}
