/**
 * Turn-taking public boundary (Wave 8 PR 8.1):
 * Multimodal EOT v1.1, Full-Duplex 4-Class Overlap Arbiter, and TASTE2 Delivered-Boundary Ledger.
 *
 * @module speech/turn-taking
 */

export {
  createMultimodalEotEvaluator,
  livekitEotV11On,
  multimodalEotInkProfile,
} from './multimodal-eot.js';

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
  type DeliveredTruncationResult,
  type ProvenanceSpan,
  type WordTimingEntry,
} from './delivered-boundary-ledger.js';

export {
  RustHumanPerceptionSession,
  rustAcousticEotOn,
  type AcousticEotEvaluation,
  type AcousticSceneCue,
  type EntrainmentSnapshot,
  type HumanPerceptionOptions,
  type NativePerceptionBindings,
  type PerceptionFrameReport,
} from './rust-human-perception.js';

export {
  RustVapProjectionSession,
  rustVapProjectionOn,
  type NativeVapEngineCtor,
  type VapProjectionOptions,
  type VapProjectionReport,
  type VapStepSignal,
} from './rust-vap-projection.js';
