import { describe, expect, it, vi } from 'vitest';

vi.unmock('../../utils/safe-logger.js');

import { FLAG_MANIFEST } from '../flag-manifest.js';
import {
  GRADUATION_MANIFEST,
  RETIREMENT_CANDIDATE_MANIFEST,
  WAVE0_PROMOTION_MANIFEST,
  WAVE_DEFERRED_EXEMPTIONS,
  getGraduationEntry,
  validateGraduationManifest,
  type GraduationManifestEntry,
} from '../flag-graduation-manifest.js';
import {
  GRADUATION_TIERS,
  REQUIRED_SOAK_HOURS,
  WAVE7_SUPERHUMAN_GATE_CHECKS,
  detectStaleFlags,
  evaluateFlagGraduation,
  type EvalGateSnapshot,
  type FlagGraduationRequest,
} from '../flag-graduation-policy.js';

const NOW_ISO = '2026-12-09T18:00:00.000Z';

function passingEvalSnapshot(overrides: Partial<EvalGateSnapshot> = {}): EvalGateSnapshot {
  return {
    suiteVersion: 'wave7-v1',
    totalChecks: WAVE7_SUPERHUMAN_GATE_CHECKS,
    passedChecks: WAVE7_SUPERHUMAN_GATE_CHECKS,
    failedCheckIds: [],
    crisisRegressions: 0,
    privacyRegressions: 0,
    evaluatedAtIso: '2026-12-09T12:00:00.000Z',
    ...overrides,
  };
}

function validRequest(overrides: Partial<FlagGraduationRequest> = {}): FlagGraduationRequest {
  return {
    flag: 'PREEMPTIVE_TTS',
    kind: 'experiment',
    currentTier: 'owner',
    targetTier: 'canary',
    soakHoursInCurrentTier: REQUIRED_SOAK_HOURS.owner,
    evalSnapshot: passingEvalSnapshot(),
    isCrisisLane: false,
    crisisOwnerApproved: false,
    expiresOn: '2027-02-01',
    requiredPrerequisites: [],
    activeFlags: new Set<string>(),
    nowIso: NOW_ISO,
    ...overrides,
  };
}

describe('evaluateFlagGraduation', () => {
  it('allows sequential promotion across all cohort tiers when all gates pass', () => {
    for (let i = 0; i < GRADUATION_TIERS.length - 1; i++) {
      const currentTier = GRADUATION_TIERS[i];
      const targetTier = GRADUATION_TIERS[i + 1];
      const decision = evaluateFlagGraduation(
        validRequest({
          currentTier,
          targetTier,
          soakHoursInCurrentTier: REQUIRED_SOAK_HOURS[currentTier],
        })
      );
      expect(decision.allowed).toBe(true);
      expect(decision.reasons).toEqual([]);
    }
  });

  it('fails closed when eval snapshot is missing, incomplete, failed, stale, or regressed', () => {
    const missing = evaluateFlagGraduation(validRequest({ evalSnapshot: null }));
    expect(missing.allowed).toBe(false);
    expect(missing.reasons.map((r) => r.code)).toContain('EVAL_SNAPSHOT_MISSING');

    const incomplete = evaluateFlagGraduation(
      validRequest({ evalSnapshot: passingEvalSnapshot({ totalChecks: 26, passedChecks: 26 }) })
    );
    expect(incomplete.allowed).toBe(false);
    expect(incomplete.reasons.map((r) => r.code)).toContain('EVAL_CHECKS_INCOMPLETE');

    const failed = evaluateFlagGraduation(
      validRequest({
        evalSnapshot: passingEvalSnapshot({
          passedChecks: 26,
          failedCheckIds: ['check-14-memory-erasure'],
        }),
      })
    );
    expect(failed.allowed).toBe(false);
    expect(failed.reasons.map((r) => r.code)).toContain('EVAL_CHECKS_FAILED');

    const regressed = evaluateFlagGraduation(
      validRequest({
        evalSnapshot: passingEvalSnapshot({
          evaluatedAtIso: '2026-12-01T00:00:00.000Z',
          crisisRegressions: 1,
          privacyRegressions: 2,
        }),
      })
    );
    expect(regressed.allowed).toBe(false);
    expect(regressed.reasons.map((r) => r.code)).toEqual(
      expect.arrayContaining(['EVAL_SNAPSHOT_STALE', 'CRISIS_REGRESSION', 'PRIVACY_REGRESSION'])
    );
  });

  it('blocks crisis-lane flags unless owner approval is explicitly granted', () => {
    const blocked = evaluateFlagGraduation(
      validRequest({ flag: 'CONTEXT_PACKET', isCrisisLane: true, crisisOwnerApproved: false })
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.reasons.map((r) => r.code)).toContain('CRISIS_APPROVAL_REQUIRED');

    const approved = evaluateFlagGraduation(
      validRequest({ flag: 'CONTEXT_PACKET', isCrisisLane: true, crisisOwnerApproved: true })
    );
    expect(approved.allowed).toBe(true);
  });

  it('blocks tier skips, short soak, inactive prerequisites, expired and unexpiring experiments', () => {
    const decision = evaluateFlagGraduation(
      validRequest({
        currentTier: 'off',
        targetTier: 'dev',
        soakHoursInCurrentTier: -1,
        expiresOn: '2026-12-01',
        requiredPrerequisites: ['BQ_EVENTS'],
        activeFlags: new Set<string>(),
      })
    );
    expect(decision.allowed).toBe(false);
    expect(decision.reasons.map((r) => r.code)).toEqual(
      expect.arrayContaining([
        'NON_SEQUENTIAL_TIER',
        'INSUFFICIENT_SOAK',
        'FLAG_EXPIRED',
        'PREREQUISITE_INACTIVE',
      ])
    );

    const noExpiry = evaluateFlagGraduation(validRequest({ expiresOn: undefined }));
    expect(noExpiry.allowed).toBe(false);
    expect(noExpiry.reasons.map((r) => r.code)).toContain('MISSING_EXPIRY');
  });
});

describe('detectStaleFlags', () => {
  it('flags expired, missing-expiry, unexempted stale dark launches, and retire candidates', () => {
    const report = detectStaleFlags(
      [
        {
          flag: 'FICTIONAL_EXPIRED',
          kind: 'experiment',
          defaultValue: 'off',
          owner: 'voice',
          expiresOn: '2026-12-01',
          firstSeen: '2026-09-01',
        },
        { flag: 'FICTIONAL_NO_EXPIRY', kind: 'experiment', defaultValue: 'off', owner: 'memory' },
        {
          flag: 'FICTIONAL_DARK_STALE',
          kind: 'experiment',
          defaultValue: 'shadow',
          owner: 'voice',
          expiresOn: '2027-02-01',
          firstSeen: '2026-10-15',
        },
        {
          flag: 'FICTIONAL_WAVE9_DEFERRED',
          kind: 'experiment',
          defaultValue: 'off',
          owner: 'intelligence',
          expiresOn: '2027-02-01',
          firstSeen: '2026-10-01',
          disposition: 'defer_wave8_12',
          deferredWave: 'wave9',
        },
        {
          flag: 'FICTIONAL_KILL_SWITCH',
          kind: 'kill-switch',
          defaultValue: 'on',
          owner: 'platform',
        },
        {
          flag: 'FICTIONAL_RETIRE',
          kind: 'experiment',
          defaultValue: 'off',
          owner: 'platform',
          disposition: 'retire',
        },
      ],
      { today: '2026-12-09', staleWindowDays: 30 }
    );

    expect(report.counts).toEqual({
      expired: 1,
      missingExpiry: 1,
      darkLaunchStale: 1,
      retireCandidate: 1,
    });
    expect(report.findings.map((f) => f.flag)).toEqual([
      'FICTIONAL_EXPIRED',
      'FICTIONAL_NO_EXPIRY',
      'FICTIONAL_DARK_STALE',
      'FICTIONAL_RETIRE',
    ]);
  });
});

describe('GRADUATION_MANIFEST integrity', () => {
  it('references only real FLAG_MANIFEST entries with valid acyclic prerequisites', () => {
    const registered = new Set(Object.keys(FLAG_MANIFEST));
    expect(validateGraduationManifest(registered, GRADUATION_MANIFEST)).toEqual([]);
    expect(WAVE0_PROMOTION_MANIFEST.length).toBeGreaterThanOrEqual(25);
    expect(WAVE_DEFERRED_EXEMPTIONS.length).toBeGreaterThanOrEqual(10);
    expect(RETIREMENT_CANDIDATE_MANIFEST.length).toBeGreaterThanOrEqual(5);
    expect(getGraduationEntry('CONTEXT_PACKET')?.disposition).toBe('promote_wave0');
    expect(getGraduationEntry('DELIBERATION')?.disposition).toBe('defer_wave8_12');
    expect(getGraduationEntry('INTELLIGENCE_QUEUE')?.disposition).toBe('retire');
  });

  it('rejects unknown flags, duplicates, and circular prerequisites', () => {
    const registered = new Set(['A', 'B']);
    const mk = (
      flag: string,
      targetTier: 'prod' | 'off',
      prerequisites: readonly string[]
    ): GraduationManifestEntry => ({
      flag,
      disposition: 'promote_wave0',
      wave: 'wave0',
      targetTier,
      prerequisites,
      requiresCrisisApproval: false,
      rationale: `fictional ${flag}`,
    });
    const errors = validateGraduationManifest(registered, [
      mk('A', 'prod', ['B']),
      mk('B', 'prod', ['A']),
      mk('NON_EXISTENT_FLAG', 'off', ['MISSING_PREREQ']),
    ]);
    expect(errors.some((e) => e.includes('Circular prerequisite'))).toBe(true);
    expect(errors.some((e) => e.includes('unknown flag NON_EXISTENT_FLAG'))).toBe(true);
    expect(errors.some((e) => e.includes('cannot target tier off'))).toBe(true);
    expect(errors.some((e) => e.includes('unknown prerequisite MISSING_PREREQ'))).toBe(true);
  });
});

describe('flag-graduation-policy logger zero-PII contract', () => {
  it('emits structured non-PII logs with >= 1 spy hit and zero PII tokens', () => {
    const fictionalEmail = 'alice.fictional@example.invalid';
    const fictionalPhone = '+15550100199';
    const fictionalUser = 'usr_fictional_001';
    const lines: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    try {
      evaluateFlagGraduation(validRequest({ flag: 'PREEMPTIVE_TTS' }));
      detectStaleFlags(
        [
          {
            flag: 'FICTIONAL_CHECK',
            kind: 'experiment',
            defaultValue: 'off',
            owner: 'voice',
            expiresOn: '2027-02-01',
            firstSeen: '2026-12-01',
          },
        ],
        { today: '2026-12-09' }
      );
    } finally {
      stderrSpy.mockRestore();
    }

    const policyLines = lines.filter((line) => line.includes('"module":"flag-graduation-policy"'));
    expect(policyLines.length).toBeGreaterThanOrEqual(2);
    const joined = policyLines.join('\n');
    expect(joined).not.toContain(fictionalEmail);
    expect(joined).not.toContain(fictionalPhone);
    expect(joined).not.toContain(fictionalUser);
    expect(joined).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    expect(joined).not.toMatch(/\+1\d{10}/);
  });
});
