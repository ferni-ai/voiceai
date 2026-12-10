/**
 * Static memory-purity + per-module module-load logger spy privacy test for
 * `src/intelligence/prediction/`:
 * - Static checks: zero `@google-cloud/firestore` / `firebase-admin` imports,
 *   zero `h-uman` references, every production module <= 300 lines.
 * - Per-module logger spy privacy check: intercepts `createLogger` BEFORE module load,
 *   snapshots every log call BEFORE Vitest `clearMocks`, asserts `>= 1` spy hit per
 *   logger-bearing module (`moment-radar`, `outcome-calibrator`, `proactive-dispatch-gate`,
 *   `cue-waker`), and asserts 0 fictional PII canary leaks across all log payloads.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0199, sam.rivera@example.com).
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const capturedLogs = vi.hoisted(
  (): Array<{ module: string; level: string; args: unknown[] }> => []
);

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: (opts: { module?: string } | string) => {
    const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
    const record =
      (level: string) =>
      (...args: unknown[]): void => {
        capturedLogs.push({ module: mod, level, args });
      };
    return {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    };
  },
}));

import {
  buildCalibrationReport,
  evaluateDueCueTriggers,
  evaluateProactiveDispatchGate,
  resolvePredictionOutcomeEntry,
  runMomentRadar,
} from '../index.js';

const PREDICTION_DIR = join(__dirname, '..');
const LOGGER_MODULES = [
  'moment-radar',
  'outcome-calibrator',
  'proactive-dispatch-gate',
  'cue-waker',
] as const;

const PII_CANARIES = [
  'Sam Rivera',
  'Mia',
  'Biscuit',
  '555-0199',
  'sam.rivera@example.com',
  'therapy intake note',
] as const;

const NOW = '2026-12-09T19:00:00.000Z';

describe('src/intelligence/prediction static purity & hygiene', () => {
  const prodFiles = readdirSync(PREDICTION_DIR).filter(
    (f) => f.endsWith('.ts') && !f.endsWith('.test.ts')
  );

  it('has zero Firestore/firebase-admin imports, zero h-uman references, and <= 300 lines per file', () => {
    expect(prodFiles.length).toBeGreaterThanOrEqual(6);
    for (const file of prodFiles) {
      const text = readFileSync(join(PREDICTION_DIR, file), 'utf8');
      const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
      expect(lines, `${file} exceeds 300 lines`).toBeLessThanOrEqual(300);
      expect(text, `${file} must not import Firestore`).not.toMatch(
        /@google-cloud\/firestore|firebase-admin/
      );
      expect(text, `${file} must not mention h-uman`).not.toMatch(/h-uman/i);
    }
  });
});

describe('per-module logger spy privacy invariant (non-vacuous)', () => {
  it('records >= 1 log hit per logger-bearing module and leaks 0 PII canaries', () => {
    const startIdx = capturedLogs.length;

    const radar = runMomentRadar({
      userId: 'u_sam_rivera',
      nowIso: NOW,
      entities: [
        {
          id: 'ent_sam',
          type: 'self',
          canonicalName: 'Sam Rivera 555-0199 sam.rivera@example.com',
          domain: 'general',
          sensitivity: 'ordinary',
          forgottenAt: null,
          mergedIntoId: null,
        },
        {
          id: 'ent_mia',
          type: 'person',
          canonicalName: 'Mia',
          domain: 'people',
          sensitivity: 'ordinary',
          forgottenAt: null,
          mergedIntoId: null,
        },
      ],
      edges: [],
      hyperedges: [
        {
          id: 'he_canary_1',
          trigger: 'anniversary',
          summary: 'Sam Rivera and Mia walk Biscuit — therapy intake note 555-0199',
          roles: [
            { role: 'agent', entityId: 'ent_sam' },
            { role: 'recipient', entityId: 'ent_mia' },
          ],
          temporal: { validFrom: '2026-12-10T18:00:00.000Z', validTo: null, invalidatedAt: null },
          lifecycle: 'upcoming',
          affect: { valence: 0.7, arousal: 0.4 },
          cueTrigger: {
            kind: 'date_before',
            fireAt: '2026-12-10T18:00:00.000Z',
            leadDays: 3,
            firedAt: null,
            cancelledAt: null,
          },
          evidenceClaimIds: ['clm_canary'],
          domain: 'dates',
          sensitivity: 'ordinary',
          belief: {
            mean: 0.85,
            variance: 0.03,
            observationCount: 4,
            calibrationBucket: 'direct_confirmed',
          },
          forgottenAt: null,
        },
      ],
      env: { PREDICTIVE_COMPANION: 'on' },
    });

    expect(radar.predictions.length).toBeGreaterThan(0);

    const resolved = resolvePredictionOutcomeEntry(radar.predictions[0]!, {
      outcome: 'occurred',
      resolvedAt: NOW,
    });
    expect(resolved).not.toBeNull();
    buildCalibrationReport([resolved!.observation]);

    evaluateProactiveDispatchGate({
      channel: 'outreach-jobs',
      nowIso: NOW,
      timeZone: 'America/New_York',
      predictionId: radar.predictions[0]!.id,
      rawConfidence: 0.85,
    });

    evaluateDueCueTriggers({
      nowIso: NOW,
      hyperedges: [
        {
          id: 'he_canary_1',
          trigger: 'anniversary',
          summary: 'Sam Rivera and Mia walk Biscuit — therapy intake note sam.rivera@example.com',
          roles: [{ role: 'recipient', entityId: 'ent_mia' }],
          temporal: { validFrom: '2026-12-10T18:00:00.000Z', validTo: null, invalidatedAt: null },
          lifecycle: 'upcoming',
          affect: { valence: 0.7, arousal: 0.4 },
          cueTrigger: {
            kind: 'date_before',
            fireAt: '2026-12-10T18:00:00.000Z',
            leadDays: 3,
            firedAt: null,
            cancelledAt: null,
          },
          evidenceClaimIds: ['clm_canary'],
          domain: 'dates',
          sensitivity: 'ordinary',
          belief: {
            mean: 0.85,
            variance: 0.03,
            observationCount: 4,
            calibrationBucket: 'direct_confirmed',
          },
          forgottenAt: null,
        },
      ],
      timeZone: 'America/New_York',
      env: { PREDICTIVE_COMPANION: 'on' },
    });

    // Snapshot captured calls immediately before any Vitest clearMocks hook runs.
    const snapshot = capturedLogs.slice(startIdx);
    const countsByModule = new Map<string, number>();
    for (const entry of snapshot) {
      countsByModule.set(entry.module, (countsByModule.get(entry.module) ?? 0) + 1);
    }

    for (const mod of LOGGER_MODULES) {
      expect(
        countsByModule.get(mod) ?? 0,
        `expected >= 1 logger spy hit for module "${mod}"`
      ).toBeGreaterThanOrEqual(1);
    }

    const serialized = JSON.stringify(snapshot);
    for (const canary of PII_CANARIES) {
      expect(serialized, `PII canary "${canary}" leaked in structured logs`).not.toContain(canary);
    }
  });
});
