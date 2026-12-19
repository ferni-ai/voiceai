/**
 * Live Perceptual Audio QoE & WebRTC RTP-Latency Correlator.
 *
 * Maintains a bounded ring buffer linking WebRTC RTP impairments (jitter, packet
 * loss, concealed audio) to turn latency (TTFT, G2G), computes Pearson correlations
 * and rolling MOS summaries, and emits zero-PII OTel span attributes.
 *
 * @module observability/audio-qoe/correlator
 */

import {
  MOS_DEGRADED_THRESHOLD,
  clamp,
  estimatePerceptualMos,
  pearsonCorrelation,
  round3,
  selectAudioMitigation,
  type AudioMitigationAction,
  type AudioQoeSampleInput,
} from './mos-model.js';

export type { AudioQoeSampleInput };

interface AudioQoeObservation {
  readonly timestampMs: number;
  readonly jitterMs: number;
  readonly packetLossPct: number;
  readonly concealedAudioRatio: number;
  readonly rttMs: number;
  readonly ttftMs: number | null;
  readonly g2gMs: number | null;
  readonly rFactor: number;
  readonly estimatedMos: number;
  readonly mitigation: AudioMitigationAction;
}

interface AudioQoeCorrelations {
  readonly jitterToTtftR: number | null;
  readonly lossToG2gR: number | null;
  readonly concealmentToMosR: number | null;
}

interface AudioQoeSummary {
  readonly sampleCount: number;
  readonly avgMos: number;
  readonly minMos: number;
  readonly avgJitterMs: number;
  readonly avgPacketLossPct: number;
  readonly avgConcealedRatio: number;
  readonly degradedSampleRatio: number;
  readonly correlations: AudioQoeCorrelations;
  readonly recommendedMitigation: AudioMitigationAction;
}

interface AudioQoeSpanAttributes {
  readonly audioMosScore: number;
  readonly rtpPacketLossPct: number;
  readonly rtpJitterMs: number;
  readonly audioConcealedRatio: number;
  readonly audioMitigation: AudioMitigationAction;
}

const DEFAULT_MAX_SAMPLES = 256;

function extractPaired(
  samples: readonly AudioQoeObservation[],
  pickX: (s: AudioQoeObservation) => number,
  pickY: (s: AudioQoeObservation) => number | null
): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of samples) {
    const y = pickY(s);
    if (y !== null) {
      xs.push(pickX(s));
      ys.push(y);
    }
  }
  return { xs, ys };
}

export function toAudioQoeSpanAttributes(obs: AudioQoeObservation): AudioQoeSpanAttributes {
  return {
    audioMosScore: obs.estimatedMos,
    rtpPacketLossPct: obs.packetLossPct,
    rtpJitterMs: obs.jitterMs,
    audioConcealedRatio: obs.concealedAudioRatio,
    audioMitigation: obs.mitigation,
  };
}

class AudioQoeCorrelator {
  private readonly maxSamples: number;
  private readonly samples: AudioQoeObservation[] = [];

  constructor(maxSamples = DEFAULT_MAX_SAMPLES) {
    this.maxSamples = Math.max(8, Math.min(2048, Math.floor(maxSamples)));
  }

  record(input: AudioQoeSampleInput): AudioQoeObservation {
    const jitterMs = round3(clamp(input.jitterMs, 0, 500));
    const packetLossPct = round3(clamp(input.packetLossPct, 0, 100));
    const concealedAudioRatio = round3(clamp(input.concealedAudioRatio, 0, 1));
    const rttMs = round3(clamp(input.rttMs ?? 40, 0, 2000));
    const { rFactor, mos } = estimatePerceptualMos(input);
    const mitigation = selectAudioMitigation(mos, jitterMs, packetLossPct, concealedAudioRatio);

    const obs: AudioQoeObservation = {
      timestampMs: input.timestampMs ?? Date.now(),
      jitterMs,
      packetLossPct,
      concealedAudioRatio,
      rttMs,
      ttftMs:
        input.ttftMs !== undefined && Number.isFinite(input.ttftMs)
          ? round3(Math.max(0, input.ttftMs))
          : null,
      g2gMs:
        input.g2gMs !== undefined && Number.isFinite(input.g2gMs)
          ? round3(Math.max(0, input.g2gMs))
          : null,
      rFactor,
      estimatedMos: mos,
      mitigation,
    };

    this.samples.push(obs);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
    return obs;
  }

  getSummary(): AudioQoeSummary {
    const n = this.samples.length;
    if (n === 0) {
      return {
        sampleCount: 0,
        avgMos: 4.4,
        minMos: 4.4,
        avgJitterMs: 0,
        avgPacketLossPct: 0,
        avgConcealedRatio: 0,
        degradedSampleRatio: 0,
        correlations: { jitterToTtftR: null, lossToG2gR: null, concealmentToMosR: null },
        recommendedMitigation: 'healthy',
      };
    }

    let sumMos = 0;
    let minMos = 5;
    let sumJitter = 0;
    let sumLoss = 0;
    let sumConcealed = 0;
    let degraded = 0;

    for (const s of this.samples) {
      sumMos += s.estimatedMos;
      if (s.estimatedMos < minMos) minMos = s.estimatedMos;
      sumJitter += s.jitterMs;
      sumLoss += s.packetLossPct;
      sumConcealed += s.concealedAudioRatio;
      if (s.estimatedMos < MOS_DEGRADED_THRESHOLD) degraded++;
    }

    const avgMos = round3(sumMos / n);
    const avgJitterMs = round3(sumJitter / n);
    const avgPacketLossPct = round3(sumLoss / n);
    const avgConcealedRatio = round3(sumConcealed / n);

    const jitterTtft = extractPaired(
      this.samples,
      (s) => s.jitterMs,
      (s) => s.ttftMs
    );
    const lossG2g = extractPaired(
      this.samples,
      (s) => s.packetLossPct,
      (s) => s.g2gMs
    );
    const concealMos = extractPaired(
      this.samples,
      (s) => s.concealedAudioRatio,
      (s) => s.estimatedMos
    );

    return {
      sampleCount: n,
      avgMos,
      minMos: round3(minMos),
      avgJitterMs,
      avgPacketLossPct,
      avgConcealedRatio,
      degradedSampleRatio: round3(degraded / n),
      correlations: {
        jitterToTtftR: pearsonCorrelation(jitterTtft.xs, jitterTtft.ys),
        lossToG2gR: pearsonCorrelation(lossG2g.xs, lossG2g.ys),
        concealmentToMosR: pearsonCorrelation(concealMos.xs, concealMos.ys),
      },
      recommendedMitigation: selectAudioMitigation(
        avgMos,
        avgJitterMs,
        avgPacketLossPct,
        avgConcealedRatio
      ),
    };
  }

  reset(): void {
    this.samples.length = 0;
  }
}

const defaultCorrelator = new AudioQoeCorrelator();

export function getAudioQoeCorrelator(): AudioQoeCorrelator {
  return defaultCorrelator;
}
