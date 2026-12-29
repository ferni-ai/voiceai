// Same-words tone pairs (fixtures/pairs.json): one caller line said two ways.
// The judge is told both deliveries and shown both of Ferni's replies, in a
// hashed order, and says which reply answered which delivery. Matching them
// means the voice changed the reply. With no voice note (arm "none") both
// requests are the same, so the rate sits at 0.5: that is the floor.
// One pair is one observation per sample and arm; the interval resamples
// pairs (judge-stats.mjs).

import { estimate, hashSeed, intervalAt } from '../judge-stats.mjs';

export const ARMS = ['none', 'live', 'owner'];

/**
 * The note the proposed owner (speech/audio-prosody/caller-prosody.ts) would
 * add: this turn against the caller's usual voice. Nothing on a steady turn.
 */
export function ownerNote(owner) {
  if (!owner) return '';
  const signed = (v, unit) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} ${unit}`;
  return (
    `[Voice this turn vs their usual: ${owner.label}; pitch ${signed(owner.pitch, 'st')}, ` +
    `loudness ${signed(owner.loud, 'dB')}, pace ${owner.pace.toFixed(2)}x. ` +
    `Let this shape your tone; never mention their voice.]`
  );
}

/** Which reply and which description the judge sees first, fixed per pair, sample and arm. */
export function judgeOrder(pairId, sample, arm) {
  const h = hashSeed(`${pairId}#${sample}#${arm}`);
  return { replyFirst: h & 1 ? 'b' : 'a', saidFirst: h & 2 ? 'b' : 'a' };
}

/**
 * verdict.r1 names the description ("D1", "D2" or "unsure") the judge gave the
 * first reply shown. 1 when that matches, 0 when swapped, 0.5 when unsure.
 */
export function matchScore(order, verdict) {
  const pick = verdict?.r1;
  if (pick !== 'D1' && pick !== 'D2') return 0.5;
  const saidSide = pick === 'D1' ? order.saidFirst : order.saidFirst === 'a' ? 'b' : 'a';
  return Number(saidSide === order.replyFirst);
}

/** rows: [{ pair, arm, score }]. Per arm: mean match rate with a 95% interval over pairs. */
export function matchRates(rows) {
  const out = {};
  for (const arm of ARMS) {
    const mine = rows.filter((r) => r.arm === arm && r.score !== null);
    if (mine.length === 0) continue;
    const est = estimate(
      mine.map((r) => r.score),
      mine.map((r) => r.pair)
    );
    const [lo, hi] = intervalAt(est, 0.05);
    out[arm] = { mean: est.mean, lo, hi, n: mine.length };
  }
  return out;
}
