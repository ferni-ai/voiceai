/**
 * Turn-taking public boundary (Wave 8 PR 8.1):
 * Multimodal EOT v1.1, Full-Duplex 4-Class Overlap Arbiter, and TASTE2 Delivered-Boundary Ledger.
 *
 * @module speech/turn-taking
 */

export { MID_THOUGHT_HOLD_MS, isIncompleteMidThoughtClause } from './mid-thought-clause.js';

export {
  createMultimodalEotEvaluator,
  livekitEotV11On,
  multimodalEotInkProfile,
  type EotDecision,
  type MultimodalEotPredictor,
} from './multimodal-eot.js';

export {
  createLiveKitEotPredictor,
  type LiveKitEotPredictionSnapshot,
} from './livekit-eot-predictor.js';

export {
  classifyOverlap,
  fullDuplexOverlapArbiterOn,
  type OverlapArbiterDecision,
  type OverlapClass,
  type OverlapSignal,
} from './overlap-arbiter.js';

export {
  PROVENANCE_SPAN_EXTRA,
  attachDeliveredBoundaryLedger,
  createDeliveredBoundaryLedger,
  getDeliveredBoundaryLedger,
  getSessionBoundaryLedger,
  taste2BoundaryTruncationOn,
  type DeliveredBoundaryLedger,
  type DeliveredTruncationResult,
  type ProvenanceSpan,
  type WordTimingEntry,
} from './delivered-boundary-ledger.js';

export {
  RustHumanPerceptionSession,
  resamplePcmTo16k,
  rustAcousticEotOn,
  type AcousticEotEvaluation,
  type AcousticSceneCue,
  type HumanPerceptionOptions,
  type PerceptionFrameReport,
} from './rust-human-perception.js';

export {
  RustVapProjectionSession,
  rustVapProjectionOn,
  type VapProjectionOptions,
  type VapProjectionReport,
} from './rust-vap-projection.js';

export {
  createInitialHysteresis,
  createInitialSpeakerTempo,
  evaluateAdaptiveEouPolicy,
  updateSpeakerTempo,
  type AdaptiveEouDecision,
  type AdaptiveEouInput,
  type AdaptiveEouPolicyConfig,
  type EouHysteresisState,
  type SpeakerTempoState,
} from './adaptive-eou-policy.js';
