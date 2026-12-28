import { describe, expect, it, vi } from 'vitest';

vi.unmock('../../../src/utils/safe-logger.js');

import { parseCliArgs, runFlagGraduationCheck } from '../flag-graduation-check.js';
import type { GraduationManifestEntry } from '../../../src/config/flag-graduation-manifest.js';

describe('flag-graduation-check CLI', () => {
  it('parses CLI flags cleanly', () => {
    expect(parseCliArgs(['--json', '--strict', '--today=2026-12-09', '--stale-days=45'])).toEqual({
      today: '2026-12-09',
      staleWindowDays: 45,
      strict: true,
      json: true,
    });
  });

  it('passes in non-strict mode against the live manifest with zero validation errors', () => {
    const result = runFlagGraduationCheck({
      today: '2026-12-09',
      staleWindowDays: 30,
      strict: false,
      json: true,
    });
    expect(result.exitCode).toBe(0);
    expect(result.manifestErrors).toEqual([]);
    expect(result.audit.totalInspected).toBeGreaterThanOrEqual(281);
    expect(result.wave0Count).toBeGreaterThanOrEqual(25);
  });

  it('fails closed with exitCode 1 in strict mode when expired or stale dark launches exist', () => {
    const result = runFlagGraduationCheck({
      today: '2026-12-09',
      staleWindowDays: 30,
      strict: true,
      json: true,
    });
    expect(result.exitCode).toBe(1);
    expect(
      result.audit.counts.expired +
        result.audit.counts.missingExpiry +
        result.audit.counts.darkLaunchStale
    ).toBeGreaterThan(0);
  });

  it('fails closed with exitCode 1 when graduation manifest contains an unknown flag', () => {
    const invalidEntries: GraduationManifestEntry[] = [
      {
        flag: 'FICTIONAL_UNKNOWN_FLAG',
        disposition: 'promote_wave0',
        wave: 'wave0',
        targetTier: 'prod',
        prerequisites: [],
        requiresCrisisApproval: false,
        rationale: 'fictional broken entry',
      },
    ];
    const result = runFlagGraduationCheck({
      today: '2026-12-09',
      staleWindowDays: 30,
      strict: false,
      json: true,
      manifestEntries: invalidEntries,
    });
    expect(result.exitCode).toBe(1);
    expect(result.manifestErrors.length).toBeGreaterThan(0);
  });

  it('emits structured non-PII logs with >= 1 spy hit and zero PII tokens', () => {
    const fictionalEmail = 'bob.fictional@example.invalid';
    const fictionalPhone = '+15550100288';
    const fictionalUser = 'usr_fictional_002';
    const lines: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    try {
      runFlagGraduationCheck({
        today: '2026-12-09',
        staleWindowDays: 30,
        strict: false,
        json: false,
      });
    } finally {
      stderrSpy.mockRestore();
    }

    const cliLines = lines.filter((line) => line.includes('"module":"flag-graduation-check"'));
    expect(cliLines.length).toBeGreaterThanOrEqual(1);
    const joined = cliLines.join('\n');
    expect(joined).not.toContain(fictionalEmail);
    expect(joined).not.toContain(fictionalPhone);
    expect(joined).not.toContain(fictionalUser);
    expect(joined).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    expect(joined).not.toMatch(/\+1\d{10}/);
  });
});
