import { beforeEach, describe, expect, it, vi } from 'vitest';

const loggedByModule = vi.hoisted(() => new Map<string, unknown[][]>());

vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: (bindings: Record<string, unknown>) => {
      const mod = String(bindings.module ?? 'unknown');
      const record = (...args: unknown[]) => {
        const list = loggedByModule.get(mod) ?? [];
        list.push(args);
        loggedByModule.set(mod, list);
      };
      const fake = { debug: record, info: record, warn: record, error: record, child: () => fake };
      return fake;
    },
  };
});

import { validateSandboxCode } from '../code-policy.js';
import { MAYA_HEALTH_SCRIPT_SHA256, runMayaHealthAnalysis } from '../maya-health-analyst.js';
import {
  PETER_FINANCE_SCRIPT_SHA256,
  runPeterFinanceAnalysis,
  type EphemeralPlaidSnapshot,
} from '../peter-finance-analyst.js';
import { runSandboxedAnalysis, verifyNumericProvenance } from '../sandbox-runner.js';
import type { DailyWearableAggregate } from '../../../../intelligence/wearables/index.js';

const PII_TOKENS = [
  'Sam Rivera',
  'sam.rivera@example.com',
  '555-0142',
  'Cedar Coffee Roasters',
  'Maple Market',
  'Oak Street Rent',
];

function buildQuickHealthFixture(): DailyWearableAggregate[] {
  return Array.from({ length: 14 }, (_, i) => ({
    day: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10),
    hrvRmssdMs: 70 - i * 0.5,
    restingHeartRateBpm: 56 + i * 0.1,
    sleepDurationMinutes: 455 - i * 2,
    sleepEfficiencyPct: 90,
    steps: 8_500,
    recoveryScore: 76 - i,
  }));
}

function buildQuickCashFlowSnapshot(): EphemeralPlaidSnapshot {
  return {
    liquidBalanceUsd: 10_800,
    windowDays: 30,
    transactions: [
      { date: '2026-11-01', amountUsd: -4_500, merchantName: 'Payroll Sam Rivera' },
      { date: '2026-11-01', amountUsd: 2_400, merchantName: 'Oak Street Rent 555-0142' },
      { date: '2026-11-15', amountUsd: 2_400, merchantName: 'Maple Market sam.rivera@example.com' },
      { date: '2026-11-30', amountUsd: 2_400, merchantName: 'Cedar Coffee Roasters' },
    ],
  };
}

beforeEach(() => {
  loggedByModule.clear();
});

describe('Nature PHA sandbox static code policy', () => {
  it.each([
    [
      'outbound socket',
      'import socket\nsocket.create_connection(("example.com", 80))\nRESULT = {"x": 1}',
    ],
    [
      'urllib egress',
      'import urllib.request\nurllib.request.urlopen("https://example.com")\nRESULT = {"x": 1}',
    ],
    ['http client', 'import http.client\nRESULT = {"x": 1}'],
    ['requests egress', 'import requests\nRESULT = {"x": 1}'],
    ['os.system shell escape', 'import os\nos.system("id")\nRESULT = {"x": 1}'],
    ['subprocess escape', 'import subprocess\nsubprocess.run(["ls"])\nRESULT = {"x": 1}'],
    ['filesystem open', 'f = open("/etc/passwd")\nRESULT = {"x": 1}'],
    [
      'pathlib escape',
      'from pathlib import Path\nPath("/etc/passwd").read_text()\nRESULT = {"x": 1}',
    ],
    ['eval escape', 'RESULT = {"x": eval("1+1")}'],
    ['exec escape', 'exec("x=1")\nRESULT = {"x": 1}'],
    ['__import__ escape', '__import__("os").system("whoami")\nRESULT = {"x": 1}'],
    [
      'dunder class escape',
      'x = ().__class__.__bases__[0].__subclasses__()\nRESULT = {"x": len(x)}',
    ],
    ['non-allowlisted ctypes', 'import ctypes\nRESULT = {"x": 1}'],
  ])('rejects %s before execution', async (_label, maliciousScript) => {
    const policy = validateSandboxCode(maliciousScript);
    expect(policy.allowed).toBe(false);
    expect(policy.violations.length).toBeGreaterThan(0);

    const execRes = await runSandboxedAnalysis({
      code: maliciousScript,
      schemaId: 'security-probe',
      data: {},
      enabled: true,
    });
    expect(execRes.ok).toBe(false);
    if (!execRes.ok) expect(execRes.reason).toBe('policy_rejected');
    expect((loggedByModule.get('pha-code-policy') ?? []).length).toBeGreaterThanOrEqual(1);
  });

  it('allows pure math and statistics scripts', () => {
    const res = validateSandboxCode('import math, statistics\nRESULT = {"v": math.sqrt(9)}');
    expect(res.allowed).toBe(true);
    expect(res.violations).toEqual([]);
  });
});

describe('flag-off byte-identical parity', () => {
  it('disables sandbox and both analysts when PHA_DATA_SCIENCE_SANDBOX is off (default)', async () => {
    const offEnv = { PHA_DATA_SCIENCE_SANDBOX: 'off', SENSOR_FM_ENCODER: 'off' };
    const sandboxRes = await runSandboxedAnalysis({
      code: 'RESULT = {"v": 42}',
      schemaId: 'parity',
      data: {},
      env: offEnv,
    });
    expect(sandboxRes.ok).toBe(false);
    if (!sandboxRes.ok) expect(sandboxRes.reason).toBe('flag_disabled');
    expect(await runMayaHealthAnalysis(buildQuickHealthFixture(), { env: offEnv })).toBeNull();
    expect(await runPeterFinanceAnalysis(buildQuickCashFlowSnapshot(), { env: offEnv })).toBeNull();
  });
});

describe('provenance-code-hash verification', () => {
  it('rejects unverified LLM-invented arithmetic strings and tampered receipts', async () => {
    const llmInvented = 'Your monthly burn rate is $2,700 and runway is 4.0 months.';
    expect(verifyNumericProvenance(llmInvented, PETER_FINANCE_SCRIPT_SHA256).valid).toBe(false);

    const analysis = await runPeterFinanceAnalysis(buildQuickCashFlowSnapshot(), { enabled: true });
    expect(analysis).not.toBeNull();
    const receipt = analysis!.provenance;

    const tampered = {
      ...receipt,
      verifiedNumericOutput: { ...receipt.verifiedNumericOutput, runwayMonths: 12.0 },
    };
    expect(verifyNumericProvenance(tampered, PETER_FINANCE_SCRIPT_SHA256).valid).toBe(false);
    expect(verifyNumericProvenance(receipt, MAYA_HEALTH_SCRIPT_SHA256).valid).toBe(false);
  });
});

describe('zero-PII logger-spy across all sandbox & encoder logger modules', () => {
  it('records >= 1 log hit per logger module and leaks zero PII tokens', async () => {
    validateSandboxCode('import socket\nRESULT = {"x": 1}');
    await runMayaHealthAnalysis(buildQuickHealthFixture(), {
      enabled: true,
      sensorFmEnabled: true,
    });
    await runPeterFinanceAnalysis(buildQuickCashFlowSnapshot(), { enabled: true });

    const requiredModules = [
      'pha-code-policy',
      'pha-sandbox-runner',
      'maya-health-analyst',
      'peter-finance-analyst',
      'sensor-fm-encoder',
    ];
    for (const mod of requiredModules) {
      expect(
        (loggedByModule.get(mod) ?? []).length,
        `missing log hit for ${mod}`
      ).toBeGreaterThanOrEqual(1);
    }

    const serializedLogs = JSON.stringify([...loggedByModule.entries()]);
    for (const token of PII_TOKENS) {
      expect(serializedLogs).not.toContain(token);
    }
  });
});
