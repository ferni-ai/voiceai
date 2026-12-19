import { describe, expect, it } from 'vitest';
import {
  verifyConversationalGrounding,
  type EvidenceSpan,
  type SpokenClaimCandidate,
} from '../grounding-citation-verifier.js';

const NOW_MS = 1_800_000_000_000;

const ACTIVE_EVIDENCE: readonly EvidenceSpan[] = [
  {
    evidenceId: 'ev-cal-1',
    text: 'Dentist appointment with Dr. Patel scheduled Thursday at 3pm in Austin',
    sourceKind: 'calendar',
    validFromMs: NOW_MS - 10_000,
    validToMs: null,
    confidence: 0.95,
  },
  {
    evidenceId: 'ev-mem-stale',
    text: 'Caller lived in Seattle neighborhood Capitol Hill',
    sourceKind: 'memory',
    validFromMs: NOW_MS - 90_000,
    validToMs: NOW_MS - 5_000,
    confidence: 0.9,
  },
];

describe('verifyConversationalGrounding', () => {
  it('allows speech when factual claims match active evidence and exempts general empathy', () => {
    const claims: SpokenClaimCandidate[] = [
      {
        claimId: 'c1',
        text: 'You have your dentist appointment with Dr. Patel Thursday at 3pm.',
        claimKind: 'temporal_commitment',
        citedEvidenceIds: ['ev-cal-1'],
      },
      {
        claimId: 'c2',
        text: 'That sounds like a full week — take a breath.',
        claimKind: 'general_empathy',
        citedEvidenceIds: [],
      },
    ];

    const report = verifyConversationalGrounding({
      turnId: 'turn-1',
      nowMs: NOW_MS,
      claims,
      evidence: ACTIVE_EVIDENCE,
    });

    expect(report.gateDecision).toBe('allow_speak');
    expect(report.groundedRate).toBe(1);
    expect(report.repairDirective).toBeNull();
  });

  it('requires repair before TTS when a factual claim is unsupported by evidence', () => {
    const claims: SpokenClaimCandidate[] = [
      {
        claimId: 'c-hallucinated',
        text: 'Your flight to Tokyo departs Friday morning at 8am.',
        claimKind: 'tool_result',
        citedEvidenceIds: ['ev-cal-1'],
      },
    ];

    const report = verifyConversationalGrounding({
      turnId: 'turn-2',
      nowMs: NOW_MS,
      claims,
      evidence: ACTIVE_EVIDENCE,
    });

    expect(report.gateDecision).toBe('repair_before_tts');
    expect(report.unsupportedCount).toBe(1);
    expect(report.results[0]?.reasonCode).toBe('MISSING_OR_UNSUPPORTED_EVIDENCE');
    expect(report.repairDirective).toContain('c-hallucinated');
  });

  it('emits hedge_and_speak when a claim cites superseded bi-temporal memory', () => {
    const claims: SpokenClaimCandidate[] = [
      {
        claimId: 'c-stale',
        text: 'Since you live in Seattle Capitol Hill neighborhood.',
        claimKind: 'memory_fact',
        citedEvidenceIds: ['ev-mem-stale'],
      },
    ];

    const report = verifyConversationalGrounding({
      turnId: 'turn-3',
      nowMs: NOW_MS,
      claims,
      evidence: ACTIVE_EVIDENCE,
    });

    expect(report.gateDecision).toBe('hedge_and_speak');
    expect(report.staleCount).toBe(1);
    expect(report.results[0]?.reasonCode).toBe('STALE_SUPERSEDED_EVIDENCE');
    expect(report.repairDirective).toContain('Hedge or confirm');
  });
});
