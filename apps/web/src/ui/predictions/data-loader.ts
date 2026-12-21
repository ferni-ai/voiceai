/**
 * Predictions Data Loader
 *
 * Loads predictions from cache, API, or demo data and builds the UI payload.
 *
 * @module predictions/data-loader
 */

import { engagementService } from '../../services/engagement.service.js';
import {
  calculateDemoPredictionAccuracy,
  getDemoPredictions,
  isDemoDataEnabled,
} from '../../services/engagement-demo-data.js';
import { scoredStreak } from '../../services/prediction-data.js';
import { createLogger } from '../../utils/logger.js';
import type { PredictionsUIData } from './types.js';

const log = createLogger('PredictionsUI');

export type PredictionsLoadResult =
  | { status: 'loaded'; data: PredictionsUIData }
  | { status: 'empty' }
  | { status: 'failed' };

export async function loadPredictionsData(): Promise<PredictionsLoadResult> {
  log.debug('Loading predictions data...');

  const cachedPredictions = engagementService.getCachedPredictions();
  if (cachedPredictions.length > 0) {
    log.debug('Using cached predictions data');
    return {
      status: 'loaded',
      data: {
        predictions: cachedPredictions,
        accuracy: engagementService.calculateAccuracy(),
        totalResolved: cachedPredictions.filter((p) => p.status === 'resolved').length,
        currentStreak: scoredStreak(cachedPredictions),
      },
    };
  }

  const userId = localStorage.getItem('ferni_user_id');
  const predictions = userId ? await engagementService.fetchPredictions(userId) : [];
  if (predictions && predictions.length > 0) {
    log.debug('Loaded predictions from API');
    return {
      status: 'loaded',
      data: {
        predictions,
        accuracy: engagementService.calculateAccuracy(),
        totalResolved: predictions.filter((p) => p.status === 'resolved').length,
        currentStreak: scoredStreak(predictions),
      },
    };
  }

  if (isDemoDataEnabled()) {
    log.debug('Loading demo predictions data');
    const demoPredictions = getDemoPredictions();
    return {
      status: 'loaded',
      data: {
        predictions: demoPredictions,
        accuracy: calculateDemoPredictionAccuracy(),
        totalResolved: demoPredictions.filter((p) => p.status === 'resolved').length,
        currentStreak: scoredStreak(demoPredictions),
      },
    };
  }

  return predictions ? { status: 'empty' } : { status: 'failed' };
}
