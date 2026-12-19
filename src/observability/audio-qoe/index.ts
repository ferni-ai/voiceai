/**
 * Public barrel for Live Perceptual Audio QoE & WebRTC RTP-Latency Correlator.
 *
 * @module observability/audio-qoe
 */

export {
  getAudioQoeCorrelator,
  toAudioQoeSpanAttributes,
  type AudioQoeSampleInput,
} from './correlator.js';
