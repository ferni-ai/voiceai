/**
 * Dual-PeerConnection WebRTC Audio Quality Stats Collector.
 *
 * In LiveKit's dual-PC topology, inbound agent audio (`inbound-rtp`, `kind === 'audio'`,
 * PLC `concealedSamples`, `jitterBufferDelay`) lives on `pcManager.subscriber.pc`,
 * while uplink / `remote-inbound-rtp` lives on `pcManager.publisher.pc`.
 * Reading both PCs gives accurate perceptual audio degradation telemetry.
 */
export interface WebRtcAudioStatsSnapshot {
  packetsLost?: number;
  packetsReceived?: number;
  bytesReceived?: number;
  jitter?: number;
  roundTripTime?: number;
  fractionLost?: number;
  concealedSamples?: number;
  totalSamplesReceived?: number;
  concealmentRatio?: number;
  jitterBufferDelayMs?: number;
}

interface AudioInboundReport {
  type: string;
  kind?: string;
  mediaType?: string;
  packetsLost?: number;
  packetsReceived?: number;
  bytesReceived?: number;
  jitter?: number;
  concealedSamples?: number;
  totalSamplesReceived?: number;
  jitterBufferDelay?: number;
  jitterBufferEmittedCount?: number;
  state?: string;
  currentRoundTripTime?: number;
  fractionLost?: number;
}

async function readInboundAudio(
  pc: RTCPeerConnection,
  out: WebRtcAudioStatsSnapshot
): Promise<void> {
  const stats = await pc.getStats();
  let bestInbound: AudioInboundReport | null = null;
  let bestPackets = -1;

  stats.forEach((raw) => {
    const report = raw as AudioInboundReport;
    const isAudio = report.kind === 'audio' || report.mediaType === 'audio';
    if (report.type === 'inbound-rtp' && isAudio) {
      const pkts =
        typeof report.packetsReceived === 'number' && Number.isFinite(report.packetsReceived)
          ? report.packetsReceived
          : 0;
      if (!bestInbound || pkts > bestPackets) {
        bestInbound = report;
        bestPackets = pkts;
      }
    }
    if (
      report.type === 'candidate-pair' &&
      report.state === 'succeeded' &&
      typeof report.currentRoundTripTime === 'number' &&
      out.roundTripTime === undefined
    ) {
      out.roundTripTime = report.currentRoundTripTime;
    }
    if (
      report.type === 'remote-inbound-rtp' &&
      typeof report.fractionLost === 'number' &&
      out.fractionLost === undefined
    ) {
      out.fractionLost = report.fractionLost;
    }
  });

  if (bestInbound) {
    const report: AudioInboundReport = bestInbound;
    if (typeof report.packetsLost === 'number') out.packetsLost = report.packetsLost;
    if (typeof report.packetsReceived === 'number') out.packetsReceived = report.packetsReceived;
    if (typeof report.bytesReceived === 'number') out.bytesReceived = report.bytesReceived;
    if (typeof report.jitter === 'number') out.jitter = report.jitter;
    if (typeof report.concealedSamples === 'number') out.concealedSamples = report.concealedSamples;
    if (typeof report.totalSamplesReceived === 'number') {
      out.totalSamplesReceived = report.totalSamplesReceived;
      if (typeof report.concealedSamples === 'number' && report.totalSamplesReceived > 0) {
        out.concealmentRatio =
          Math.round((report.concealedSamples / report.totalSamplesReceived) * 10_000) / 10_000;
      }
    }
    if (
      typeof report.jitterBufferDelay === 'number' &&
      typeof report.jitterBufferEmittedCount === 'number' &&
      report.jitterBufferEmittedCount > 0
    ) {
      out.jitterBufferDelayMs =
        Math.round((report.jitterBufferDelay / report.jitterBufferEmittedCount) * 1000 * 100) / 100;
    }
  }
}

/** Collect merged WebRTC audio stats preferring subscriber PC for inbound agent audio. */
export async function collectDualPcAudioStats(
  subscriberPc: RTCPeerConnection | null,
  publisherPc: RTCPeerConnection | null
): Promise<WebRtcAudioStatsSnapshot> {
  const snapshot: WebRtcAudioStatsSnapshot = {};
  if (subscriberPc) {
    await readInboundAudio(subscriberPc, snapshot).catch(() => undefined);
  }
  if (publisherPc && publisherPc !== subscriberPc) {
    const pubStats: WebRtcAudioStatsSnapshot = {};
    await readInboundAudio(publisherPc, pubStats).catch(() => undefined);
    snapshot.roundTripTime ??= pubStats.roundTripTime;
    snapshot.fractionLost ??= pubStats.fractionLost;
    snapshot.packetsLost ??= pubStats.packetsLost;
    snapshot.packetsReceived ??= pubStats.packetsReceived;
    snapshot.bytesReceived ??= pubStats.bytesReceived;
    snapshot.jitter ??= pubStats.jitter;
    snapshot.concealedSamples ??= pubStats.concealedSamples;
    snapshot.totalSamplesReceived ??= pubStats.totalSamplesReceived;
    snapshot.concealmentRatio ??= pubStats.concealmentRatio;
    snapshot.jitterBufferDelayMs ??= pubStats.jitterBufferDelayMs;
  }
  return snapshot;
}
