/**
 * Multimodal speech/vision public facade (L3:expression).
 *
 * @module speech/multimodal
 */

export {
  MAX_KEYFRAMES_PER_TURN,
  ZeroRetentionVisionTrack,
  assertVisionCannotInvokeMutatingTool,
  type TaintedVisionContext,
  type VisionFrameAnalyzer,
  type VisionKeyframeInput,
  type VisionToolCandidate,
} from './vision-keyframe-track.js';
