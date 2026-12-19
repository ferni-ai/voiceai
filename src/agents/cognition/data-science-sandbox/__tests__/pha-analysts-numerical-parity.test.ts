import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const firestoreWrites = vi.hoisted(() => [] as unknown[]);

vi.mock('../../../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: () => ({
    collection: () => ({
      doc: () => ({
        set: (...args: unknown[]) => void firestoreWrites.push(args),
        update: (...args: unknown[]) => void firestoreWrites.push(args),
      }),
      add: (...args: unknown[]) => void firestoreWrites.push(args),
    }),
  }),
}));

import {
  formatMayaHealthSummary,
  MAYA_HEALTH_SCRIPT_SHA256,
  runMayaHealthAnalysis,
} from '../maya-health-analyst.js';
import {
  formatPeterFinanceSummary,
  PETER_FINANCE_SCRIPT_SHA256,
  runPeterFinanceAnalysis,
  type EphemeralPlaidSnapshot,
} from '../peter-finance-analyst.js';
import { verifyNumericProvenance } from '../sandbox-runner.js';
import type { DailyWearableAggregate } from '../../../../intelligence/wearables/index.js';

function build35DayHealthFixture(): DailyWearableAggregate[] {
  const days: DailyWearableAggregate[] = [];
  for (let i = 0; i < 35; i++) {
    const dayStr = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
    const dip = i === 34 ? -28 : 0;
    const sleepDip = i === 34 ? -120 : 0;
    days.push({
      day: dayStr,
      hrvRmssdMs: 72 - i * 0.4 + (i % 3 === 0 ? 1.5 : -0.75) + dip,
      restingHeartRateBpm: 56 + i * 0.12 + (i === 34 ? 8 : 0),
      sleepDurationMinutes: 465 - i * 1.5 + sleepDip,
      sleepEfficiencyPct: 91 - i * 0.15 - (i === 34 ? 12 : 0),
      deepSleepMinutes: 88,
      remSleepMinutes: 102,
      steps: 8_400 + (i % 5) * 350,
      strainScore: 11.2 + (i % 4) * 0.8,
      recoveryScore: Math.max(18, 82 - i * 0.8 + (i === 34 ? -32 : 0)),
    });
  }
  return days;
}

function groundTruthOls(ys: readonly number[]): { slope: number; intercept: number; r2: number } {
  const n = ys.length;
  const xm = (n - 1) / 2;
  const ym = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - xm) * (ys[i]! - ym);
    den += (i - xm) ** 2;
  }
  const slope = num / den;
  const intercept = ym - slope * xm;
  const ssTot = ys.reduce((a, y) => a + (y - ym) ** 2, 0);
  const ssRes = ys.reduce((a, y, i) => a + (y - (intercept + slope * i)) ** 2, 0);
  return { slope, intercept, r2: 1 - ssRes / ssTot };
}

function groundTruthZScore(ys: readonly number[]): number {
  const avg = ys.reduce((a, b) => a + b, 0) / ys.length;
  const std = Math.sqrt(ys.reduce((a, y) => a + (y - avg) ** 2, 0) / ys.length);
  return (ys[ys.length - 1]! - avg) / std;
}

function buildFictionalCashFlowSnapshot(): EphemeralPlaidSnapshot {
  return {
    liquidBalanceUsd: 10_800,
    windowDays: 30,
    transactions: [
      { date: '2026-11-01', amountUsd: -4_500, merchantName: 'Payroll Sam Rivera' },
      { date: '2026-11-01', amountUsd: 2_400, merchantName: 'Oak Street Rent' },
      { date: '2026-11-05', amountUsd: 180, merchantName: 'Maple Market' },
      { date: '2026-11-10', amountUsd: 65.5, merchantName: 'Cedar Coffee Roasters' },
      { date: '2026-11-15', amountUsd: 1_200, merchantName: 'Maple Market' },
      { date: '2026-11-20', amountUsd: 954.5, merchantName: 'Cedar Coffee Roasters' },
      { date: '2026-11-25', amountUsd: 1_200, merchantName: 'Oak Street Rent' },
      { date: '2026-11-30', amountUsd: 1_200, merchantName: 'Maple Market' },
      { date: '2026-11-30', amountUsd: 500, pending: true, merchantName: 'Pending Should Ignore' },
    ],
  };
}

beforeEach(() => {
  firestoreWrites.length = 0;
});

describe('Maya 35-day HealthKit/Whoop numerical parity & provenance', () => {
  it('matches exact closed-form OLS regressions and z-scores and attaches SensorFM', async () => {
    const fixture = build35DayHealthFixture();
    const analysis = await runMayaHealthAnalysis(fixture, {
      enabled: true,
      sensorFmEnabled: true,
    });
    expect(analysis).not.toBeNull();
    const result = analysis!;

    const hrvOls = groundTruthOls(fixture.map((d) => d.hrvRmssdMs));
    const sleepOls = groundTruthOls(fixture.map((d) => d.sleepDurationMinutes));
    const hrvZ = groundTruthZScore(fixture.map((d) => d.hrvRmssdMs));
    const sleepZ = groundTruthZScore(fixture.map((d) => d.sleepDurationMinutes));

    expect(result.metrics.windowDays).toBe(35);
    expect(result.metrics.hrvSlopePerDay).toBeCloseTo(hrvOls.slope, 4);
    expect(result.metrics.hrvIntercept).toBeCloseTo(hrvOls.intercept, 4);
    expect(result.metrics.hrvR2).toBeCloseTo(hrvOls.r2, 4);
    expect(result.metrics.hrvLatestZScore).toBeCloseTo(hrvZ, 4);
    expect(result.metrics.sleepMinutesSlopePerDay).toBeCloseTo(sleepOls.slope, 4);
    expect(result.metrics.sleepLatestZScore).toBeCloseTo(sleepZ, 4);
    expect(result.anomalyDetected).toBe(true);
    expect(result.sensorFm).not.toBeNull();
    expect(result.sensorFm!.latentVector).toHaveLength(16);

    const check = verifyNumericProvenance(result.provenance, MAYA_HEALTH_SCRIPT_SHA256);
    expect(check.valid).toBe(true);
    expect(formatMayaHealthSummary(result)).toContain('Over 35 days');
    expect(firestoreWrites).toEqual([]);
  });
});

describe('Peter ephemeral Plaid cash-flow numerical parity & W8 privacy', () => {
  it('matches exact burn-rate, runway, and 30/60/90d projection math with zero persistence', async () => {
    const analysis = await runPeterFinanceAnalysis(buildFictionalCashFlowSnapshot(), {
      enabled: true,
    });
    expect(analysis).not.toBeNull();
    const result = analysis!;

    // Ground truth: inflows=4500, outflows=7200 (pending 500 excluded), net=-2700 over 30d
    // Liquid=10800, dailyNetBurn=90 -> runway=120d (4.0mo), 30/60/90d = 8100 / 5400 / 2700
    expect(result.metrics.totalInflowUsd).toBeCloseTo(4_500, 4);
    expect(result.metrics.totalOutflowUsd).toBeCloseTo(7_200, 4);
    expect(result.metrics.netCashFlowUsd).toBeCloseTo(-2_700, 4);
    expect(result.metrics.dailyBurnRateUsd).toBeCloseTo(240, 4);
    expect(result.metrics.monthlyBurnRateUsd).toBeCloseTo(7_200, 4);
    expect(result.metrics.netMonthlyBurnUsd).toBeCloseTo(2_700, 4);
    expect(result.metrics.runwayDays).toBeCloseTo(120, 4);
    expect(result.metrics.runwayMonths).toBeCloseTo(4.0, 4);
    expect(result.metrics.projectedBalance30dUsd).toBeCloseTo(8_100, 4);
    expect(result.metrics.projectedBalance60dUsd).toBeCloseTo(5_400, 4);
    expect(result.metrics.projectedBalance90dUsd).toBeCloseTo(2_700, 4);
    expect(result.runwayRiskTier).toBe('watch');

    const check = verifyNumericProvenance(result.provenance, PETER_FINANCE_SCRIPT_SHA256);
    expect(check.valid).toBe(true);
    expect(formatPeterFinanceSummary(result)).toContain('runway is 4.0 months');
    expect(firestoreWrites).toEqual([]);
  });

  it('has zero Firestore or facts-store imports in sandbox & analyst modules (W8 static proof)', () => {
    const files = [
      'code-policy.ts',
      'sandbox-runner.ts',
      'maya-health-analyst.ts',
      'peter-finance-analyst.ts',
    ];
    for (const file of files) {
      const source = readFileSync(join(__dirname, '..', file), 'utf8');
      const codeWithoutComments = source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      expect(codeWithoutComments).not.toMatch(
        /firebase-admin|getAdminFirestore|firestore-store|rememberFact|\.collection\s*\(\s*['"](?:facts|transactions|plaid)/
      );
      expect(codeWithoutComments).not.toMatch(
        /\b(?:writeFile|writeFileSync|appendFile|appendFileSync)\b/
      );
    }
  });
});
