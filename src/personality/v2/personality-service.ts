/**
 * Personality Service Facade (v2)
 *
 * Split from personality/v2/index.ts so infrastructure/legacy-bridge.ts can
 * instantiate PersonalityService without importing the v2 barrel.
 *
 * @module personality/v2/personality-service
 */

import {
  BuildPersonalityContext,
  type BuildPersonalityContextInput,
  type PersonalityContextOutput,
} from '../application/build-personality-context.js';
import {
  RecordEmotionalMoment,
  type RecordEmotionalMomentInput,
  type RecordEmotionalMomentOutput,
} from '../application/record-emotional-moment.js';
import type { PersonalityRepository } from '../domain/interfaces/personality-repository.js';
import type { VoiceAnalyzer } from '../domain/interfaces/voice-analyzer.js';
import type { EmotionDetector } from '../domain/interfaces/emotion-detector.js';
import { getFirestorePersonalityRepository } from '../infrastructure/firestore-personality-repository.js';

export interface PersonalityServiceConfig {
  /** Repository implementation (defaults to Firestore) */
  repository?: PersonalityRepository;
  /** Voice analyzer (optional, for multimodal) */
  voiceAnalyzer?: VoiceAnalyzer;
  /** Emotion detector (optional, for enhanced detection) */
  emotionDetector?: EmotionDetector;
}

export class PersonalityService {
  private buildContextUseCase: BuildPersonalityContext;
  private recordMomentUseCase: RecordEmotionalMoment;

  constructor(config: PersonalityServiceConfig = {}) {
    const repository = config.repository ?? getFirestorePersonalityRepository();

    this.buildContextUseCase = new BuildPersonalityContext(
      repository,
      config.voiceAnalyzer,
      config.emotionDetector
    );

    this.recordMomentUseCase = new RecordEmotionalMoment(
      repository,
      config.emotionDetector,
      config.voiceAnalyzer
    );
  }

  async buildContext(input: BuildPersonalityContextInput): Promise<PersonalityContextOutput> {
    return this.buildContextUseCase.execute(input);
  }

  async recordMoment(input: RecordEmotionalMomentInput): Promise<RecordEmotionalMomentOutput> {
    return this.recordMomentUseCase.execute(input);
  }
}

export function createPersonalityService(config?: PersonalityServiceConfig): PersonalityService {
  return new PersonalityService(config);
}
