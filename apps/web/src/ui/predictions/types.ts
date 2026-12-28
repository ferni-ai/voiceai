/**
 * Predictions UI Types
 *
 * Shared data contracts and CSS token interface for the Predictions modal.
 *
 * @module predictions/types
 */

import type { PredictionData, ResolutionScore } from '../../services/prediction-data.js';

/** Records actual values (keyed by metric name) and resolves to the server's score. */
export type ResolutionSubmit = (
  id: string,
  actuals: Record<string, number>
) => Promise<ResolutionScore>;

export interface PredictionsUIData {
  predictions: PredictionData[];
  accuracy: number | null;
  totalResolved: number;
  currentStreak: number;
}

export interface PredictionsCssTokens {
  backdropBg: string;
  cardBg: string;
  cardBorder: string;
  cardShadow: string;
  personaPrimary: string;
  emptyTintStart: string;
  emptyTintEnd: string;
  emptyCtaBorder: string;
  midnightTintStart: string;
  midnightTintEnd: string;
  floatDuration: string;
  imp: string;
}
