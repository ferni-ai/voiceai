/**
 * Tests for Time Series Forecaster
 *
 * @vitest-environment node
 */

import { describe, it, expect } from 'vitest';
import {
  recordObservation,
  forecast,
  findOptimalTimes,
  analyzeTrend,
} from '../time-series-forecaster.js';

describe('TimeSeriesForecaster', () => {
  const testUserId = 'test-user-timeseries';

  describe('recordObservation', () => {
    it('should record a mood observation', () => {
      recordObservation(testUserId, 'mood', 0.7, new Date());
      // No error means success
    });

    it('should clamp values to 0-1', () => {
      recordObservation(testUserId, 'energy', 1.5, new Date());
      recordObservation(testUserId, 'energy', -0.5, new Date());
      // Should not throw
    });

    it('should accept all series types', () => {
      recordObservation(testUserId, 'mood', 0.5);
      recordObservation(testUserId, 'energy', 0.5);
      recordObservation(testUserId, 'engagement', 0.5);
      recordObservation(testUserId, 'stress', 0.5);
      // No error means success
    });
  });

  describe('forecast', () => {
    it('should return insufficient_data for new users', () => {
      const fc = forecast('brand-new-user-ts', 'mood', new Date());

      expect(fc.reliability).toBe('insufficient_data');
      expect(fc.predictedValue).toBe(0.5); // Neutral default
    });

    it('should return predictions after sufficient data', () => {
      const userId = 'test-forecast-user';

      // Fixed, flat data (7+ points required). A flat series has no trend, so the
      // forecast is the series value itself.
      for (let i = 0; i < 10; i++) {
        const date = new Date();
        date.setDate(date.getDate() - i);
        recordObservation(userId, 'mood', 0.7, date);
      }

      const fc = forecast(userId, 'mood', new Date());

      expect(fc.reliability).toBe('medium');
      expect(fc.predictedValue).toBeCloseTo(0.7, 6);
      expect(fc.components.level).toBeCloseTo(0.7, 6);
      expect(fc.components.trend).toBeCloseTo(0, 6);
      expect(fc.components.seasonality).toBe(1);
      // No fitting error, so the band is the minimum error (0.05) at 95% (z = 1.96).
      expect(fc.confidence.lower).toBeCloseTo(0.7 - 1.96 * 0.05, 6);
      expect(fc.confidence.upper).toBeCloseTo(0.7 + 1.96 * 0.05, 6);
    });

    it('should cap the forecast at 1 when the trend overshoots the scale', () => {
      const userId = 'test-forecast-overshoot-user';

      // Values the old Math.random() data could produce (0.6 to 0.8): one low
      // reading, then nine high ones. Smoothing carries the first jump forward as
      // a trend, so the raw level ends above 1 and the forecast must be clamped.
      const values = [0.6, 0.79, 0.79, 0.79, 0.79, 0.79, 0.79, 0.79, 0.79, 0.79];
      values.forEach((value, i) => {
        const date = new Date();
        date.setDate(date.getDate() - i);
        recordObservation(userId, 'mood', value, date);
      });

      const fc = forecast(userId, 'mood', new Date());

      expect(fc.components.level).toBeGreaterThan(1); // this row reaches the clamp
      expect(fc.predictedValue).toBe(1);
      expect(fc.confidence.upper).toBe(1);
      expect(fc.confidence.lower).toBeLessThan(1);
    });

    it('should add one day of trend per 24 hours ahead on a rising series, capped at 3 days', () => {
      const userId = 'test-forecast-rising-user';

      // Nine readings rising by 0.03 a day, oldest first. A straight line keeps the
      // smoothed level on the last reading (0.54) and the trend at the daily step
      // (0.03). Fewer than 10 points keeps the exact smoothing path, and fewer than
      // 14 means no seasonal factor.
      for (let i = 0; i < 9; i++) {
        const date = new Date();
        date.setDate(date.getDate() - (8 - i));
        recordObservation(userId, 'mood', 0.3 + 0.03 * i, date);
      }
      const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 60 * 60 * 1000);

      const today = forecast(userId, 'mood', new Date());
      const tomorrow = forecast(userId, 'mood', hoursFromNow(24));
      const inFourDays = forecast(userId, 'mood', hoursFromNow(96));

      expect(tomorrow.components.level).toBeCloseTo(0.54, 6);
      expect(tomorrow.components.trend).toBeCloseTo(0.03, 6);
      expect(tomorrow.components.seasonality).toBe(1);
      expect(today.predictedValue).toBeCloseTo(0.54, 4);
      expect(tomorrow.predictedValue).toBeCloseTo(0.54 + 0.03, 4);
      // The trend effect stops growing after 72 hours.
      expect(inFourDays.predictedValue).toBeCloseTo(0.54 + 3 * 0.03, 4);
    });

    it('should include seasonal components', () => {
      const userId = 'test-seasonal-user';

      // Add data with clear weekly pattern
      for (let week = 0; week < 4; week++) {
        for (let day = 0; day < 7; day++) {
          const date = new Date();
          date.setDate(date.getDate() - (week * 7 + day));

          // Higher mood on weekends
          const isWeekend = day === 0 || day === 6;
          const mood = isWeekend ? 0.8 : 0.5;

          recordObservation(userId, 'mood', mood, date);
        }
      }

      const fc = forecast(userId, 'mood', new Date());

      expect(fc.components).toBeDefined();
      expect(fc.components.seasonality).toBeDefined();
    });
  });

  describe('findOptimalTimes', () => {
    it('should return empty for users without data', () => {
      const times = findOptimalTimes('no-data-user', 'energy', 3);
      expect(times).toHaveLength(0);
    });

    it('should return sorted optimal times', () => {
      const userId = 'test-optimal-user';

      // Add enough data
      for (let i = 0; i < 14; i++) {
        const date = new Date();
        date.setDate(date.getDate() - i);
        recordObservation(userId, 'energy', 0.6, date);
      }

      const times = findOptimalTimes(userId, 'energy', 3);

      // Should be sorted by forecast value (descending for energy)
      for (let i = 1; i < times.length; i++) {
        expect(times[i - 1].forecast.predictedValue).toBeGreaterThanOrEqual(
          times[i].forecast.predictedValue
        );
      }
    });
  });

  describe('analyzeTrend', () => {
    it('should return stable for insufficient data', () => {
      const trend = analyzeTrend('no-trend-user', 'mood');

      expect(trend.direction).toBe('stable');
      expect(trend.confidence).toBeLessThan(0.5);
    });

    it('should detect improving trend', () => {
      const userId = 'test-improving-user';

      // Add improving data (older low, recent high)
      for (let i = 13; i >= 0; i--) {
        const date = new Date();
        date.setDate(date.getDate() - i);

        // Lower values in the past, higher values recently
        const mood = 0.4 + (14 - i) * 0.03;
        recordObservation(userId, 'mood', mood, date);
      }

      const trend = analyzeTrend(userId, 'mood');

      expect(trend.direction).toBe('improving');
      expect(trend.magnitude).toBeGreaterThan(0);
    });

    it('should detect declining trend', () => {
      const userId = 'test-declining-user';

      // Add declining data
      for (let i = 13; i >= 0; i--) {
        const date = new Date();
        date.setDate(date.getDate() - i);

        // Higher values in the past, lower values recently
        const mood = 0.8 - (14 - i) * 0.03;
        recordObservation(userId, 'mood', mood, date);
      }

      const trend = analyzeTrend(userId, 'mood');

      expect(trend.direction).toBe('declining');
    });
  });
});
