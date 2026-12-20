/**
 * Communication Intelligence Engine - Better Than Human Service
 *
 * Research Foundation:
 * - Politeness Theory (Brown & Levinson)
 * - Face Threat Assessment
 * - Gottman Institute Four Horsemen
 * - Marshall Rosenberg's Nonviolent Communication (NVC)
 * - Fiske's Warmth-Competence Model
 *
 * @module services/superhuman/communication-intelligence-engine
 */

import {
  analyzeAssertiveness,
  analyzeWarmthCompetence,
  assessFaceThreat,
} from './communication/tone-and-face.js';
import { detectGottmanPatterns, translateToNVC } from './communication/gottman-and-nvc.js';
import {
  analyzeMessage,
  buildCommunicationIntelligenceContext,
  loadCommunicationProfile,
  predictResponse,
  recordCommunicationOutcome,
  saveCommunicationProfile,
} from './communication/response-and-persistence.js';

export type {
  AssertivenessLevel,
  CommunicationIntelligenceProfile,
  CommunicationStyle,
  FaceType,
  GottmanHorseman,
  MessageAnalysis,
  NVCComponent,
  RelationshipCommunicationProfile,
} from './communication/types.js';

export {
  analyzeAssertiveness,
  analyzeMessage,
  analyzeWarmthCompetence,
  assessFaceThreat,
  buildCommunicationIntelligenceContext,
  detectGottmanPatterns,
  loadCommunicationProfile,
  predictResponse,
  recordCommunicationOutcome,
  saveCommunicationProfile,
  translateToNVC,
};

export const communicationIntelligenceEngine = {
  analyzeMessage,
  analyzeAssertiveness,
  analyzeWarmthCompetence,
  assessFaceThreat,
  detectGottmanPatterns,
  translateToNVC,
  predictResponse,
  loadProfile: loadCommunicationProfile,
  saveProfile: saveCommunicationProfile,
  recordOutcome: recordCommunicationOutcome,
  buildContext: buildCommunicationIntelligenceContext,
};
