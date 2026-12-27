/**
 * Acoustic & Speech-Rate Entrainment Extractor for TurnBench (`score.mjs`).
 *
 * Computes per-turn caller vs. agent speech rate (words/sec) and RMS loudness (dBFS)
 * from recorded `converse.mjs` run artifacts so `scoreTemporalPhysics` scores live
 * vocal entrainment (`entrainment.sampleCount`, `paceCorrelation`, `loudnessCorrelation`).
 */

import { existsSync } from 'node:fs';
import { readWavPcm } from './presence.mjs';

function segmentRmsDb(pcm, rate, startMs, endMs, trackStartMs) {
  const sIdx = Math.max(0, Math.floor(((startMs - trackStartMs) / 1000) * rate));
  const eIdx = Math.min(pcm.length, Math.ceil(((endMs - trackStartMs) / 1000) * rate));
  if (eIdx - sIdx < 160) return null;
  let sumSq = 0;
  for (let i = sIdx; i < eIdx; i++) {
    const norm = pcm[i] / 32768;
    sumSq += norm * norm;
  }
  const rms = Math.sqrt(sumSq / (eIdx - sIdx));
  return Math.round(20 * Math.log10(rms + 1e-6) * 10) / 10;
}

function wordCount(text) {
  return String(text ?? '')
    .replace(/<[^>]+>|\[[^\]]*\]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

/**
 * Extract aligned (caller turn -> agent reply) pace and loudness entrainment samples
 * across one or more `converse.mjs` runs.
 */
export function extractEntrainmentSamples(runs, readWav = readWavPcm) {
  const samples = [];
  for (const run of runs) {
    const userEvents = (run.events ?? []).filter((e) => e.who === 'user');
    const agentEvents = (run.events ?? []).filter((e) => e.who === 'agent');
    const mainTrack = (run.tracks ?? []).find((t) => !/background/i.test(t.name));

    let micWav = null;
    if (run.mic?.file && existsSync(run.mic.file)) {
      try {
        micWav = readWav(run.mic.file);
      } catch {
        micWav = null;
      }
    }
    let agentWav = null;
    if (mainTrack?.file && existsSync(mainTrack.file)) {
      try {
        agentWav = readWav(mainTrack.file);
      } catch {
        agentWav = null;
      }
    }

    const userSpeech = run.userSpeech ?? [];
    const results = run.results ?? [];
    for (let i = 0; i < Math.min(userSpeech.length, results.length); i++) {
      const [uStart, uEnd] = userSpeech[i];
      const r = results[i];
      if (typeof r?.replyDelayMs !== 'number') continue;
      const uDurS = Math.max(0.25, (uEnd - uStart) / 1000);

      // Final caller caption nearest to the end of this user speech window
      const turnUserEvs = userEvents.filter((e) => e.t >= uStart - 100 && e.t <= uEnd + 1600);
      const uText = turnUserEvs[turnUserEvs.length - 1]?.text ?? '';
      const uWords = wordCount(uText);
      if (uWords === 0) continue;

      // Agent reply after user ended and before next user speech
      const nextUStart = userSpeech[i + 1]?.[0] ?? Infinity;
      const aStart = r.userEndedAt + r.replyDelayMs;
      const turnAgentEvs = agentEvents.filter(
        (e) => e.t >= aStart - 500 && e.t < nextUStart && wordCount(e.text) > 2
      );
      const aText = turnAgentEvs[turnAgentEvs.length - 1]?.text ?? '';
      const aWords = wordCount(aText);
      if (aWords === 0) continue;

      const aSegs = (mainTrack?.voice ?? []).filter(
        ([vs, ve]) => vs >= aStart - 250 && ve <= nextUStart + 500
      );
      const aDurMs = aSegs.reduce((acc, [vs, ve]) => acc + Math.max(80, ve - vs), 0);
      const aDurS = Math.max(0.35, aDurMs > 0 ? aDurMs / 1000 : aWords / 2.6);

      const callerPace = Math.round((uWords / uDurS) * 100) / 100;
      const agentPace = Math.round((aWords / aDurS) * 100) / 100;

      const sample = { callerPace, agentPace };
      if (micWav && typeof run.mic?.startT === 'number') {
        const cDb = segmentRmsDb(micWav.pcm, micWav.rate, uStart, uEnd, run.mic.startT);
        if (cDb !== null) sample.callerEnergyDb = cDb;
      }
      if (agentWav && typeof mainTrack?.startT === 'number' && aSegs.length > 0) {
        const aEnd = aSegs[aSegs.length - 1][1];
        const aDb = segmentRmsDb(agentWav.pcm, agentWav.rate, aSegs[0][0], aEnd, mainTrack.startT);
        if (aDb !== null) sample.agentGainDb = aDb;
      }
      samples.push(sample);
    }
  }
  return samples;
}
