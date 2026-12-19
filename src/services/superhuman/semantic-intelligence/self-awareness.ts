/**
 * Self-Awareness Intelligence - V3.7
 *
 * Thin public facade delegating to focused self-awareness submodules:
 * - blind-spots-and-gaps: blind spot & self-perception gap detection
 * - values-and-distortions: values-behavior alignment & cognitive distortions
 * - context-formatter: LLM prompt context formatting
 * - persistence & types: Firestore storage, configuration, and caches
 *
 * @module services/superhuman/semantic-intelligence/self-awareness
 */

import {
  getBlindSpots,
  getGaps,
  getUnsurfacedBlindSpots,
  markBlindSpotSurfaced,
  recordBehavior,
  recordBlindSpotEvidence,
  recordSelfPerception,
} from './self-awareness/blind-spots-and-gaps.js';
import { formatSelfAwarenessContext } from './self-awareness/context-formatter.js';
import { clearSelfAwarenessCache } from './self-awareness/types.js';
import {
  detectDistortions,
  getDistortionProfile,
  getMisalignedValues,
  getValuesAlignment,
  recordDistortions,
  recordStatedValue,
  recordValueBehavior,
} from './self-awareness/values-and-distortions.js';

export type { CognitiveDistortionProfile } from './self-awareness/types.js';

export {
  clearSelfAwarenessCache,
  detectDistortions,
  formatSelfAwarenessContext,
  getBlindSpots,
  getDistortionProfile,
  getGaps,
  getMisalignedValues,
  getUnsurfacedBlindSpots,
  getValuesAlignment,
  markBlindSpotSurfaced,
  recordBehavior,
  recordBlindSpotEvidence,
  recordDistortions,
  recordSelfPerception,
  recordStatedValue,
  recordValueBehavior,
};

export const selfAwareness = {
  recordBlindSpot: recordBlindSpotEvidence,
  getBlindSpots,
  getUnsurfaced: getUnsurfacedBlindSpots,
  markSurfaced: markBlindSpotSurfaced,
  recordPerception: recordSelfPerception,
  recordBehavior,
  getGaps,
  recordValue: recordStatedValue,
  recordValueBehavior,
  getAlignment: getValuesAlignment,
  getMisaligned: getMisalignedValues,
  detectDistortions,
  recordDistortions,
  getDistortions: getDistortionProfile,
  format: formatSelfAwarenessContext,
  clearCache: clearSelfAwarenessCache,
};

export default selfAwareness;
