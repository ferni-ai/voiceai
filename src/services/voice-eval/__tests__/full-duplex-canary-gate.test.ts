import { describe, expect, it } from 'vitest';
import type { VoiceEvalScorePayload } from '../canary-gate-types.js';
import { DEFAULT_CANARY_THRESHOLDS, evaluateVoiceCanary } from '../full-duplex-canary-gate.js';

const VS_HUMAN_KEYS =
  'wordsPerTurn.p25 wordsPerTurn.p50 wordsPerTurn.p75 questionEndRate filledPausesPer100Words selfRepairRate disagreeRate markupArtifactRate'.split(
    ' '
  );

const makeVsHuman = (okCount: number): NonNullable<VoiceEvalScorePayload['vsHuman']> =>
  Object.fromEntries(VS_HUMAN_KEYS.map((k, idx) => [k, { value: 1, ok: idx < okCount }]));

function makeCleanRun(overrides: Partial<VoiceEvalScorePayload> = {}): VoiceEvalScorePayload {
  return {
    scenario: 'long-day',
    replies: 5,
    callerAudio: { runs: 1, timingInvalid: [] },
    gate: { passed: 17, total: 17 },
    replyDelayMs: { p50: 1859, p90: 2150, n: 4 },
    perceivedDelayMs: { p50: 1410, p90: 1850 },
    turnDelaysMs: [1910, 1859, 1840, 1820],
    audibleFalseStarts: 0,
    markupInCaptions: 0,
    therapistRate: 0,
    questionEndRate: 0.15,
    stt: { edits: 1, refWords: 60, wer: 0.017 },
    echo: { phantomCallerCaptions: 0, selfInterruptions: 0 },
    presence: { bcSteppedOnRate: 0.1, bcPerMinListening: 5.2 },
    temporalPhysics: {
      compositeScore: 84,
      turnTiming: { prematureCutoffRate: 0 },
      duplexBargeIn: { yieldCount: 1, medianYieldMs: 220, backchannelSurvivalRate: 1 },
    },
    humanness: {
      turns: 5,
      wordsPerTurn: { p25: 8, p50: 18, p75: 38, p90: 44 },
      questionEndRate: 0.15,
      selfRepairRate: 0.12,
      filledPausesPer100Words: 2.0,
      disagreeRate: 0.05,
      markupArtifactRate: 0,
    },
    vsHuman: makeVsHuman(5),
    ...overrides,
  };
}

describe('evaluateVoiceCanary — Full-Duplex Canary Gate', () => {
  it('promotes the real 6-flag v29 win (1859->1750 ms p50, vsHuman 5/8->6/8, 17/17 gates, 0 false starts)', () => {
    const baseline = [makeCleanRun({ replyDelayMs: { p50: 1859, p90: 2150, n: 4 } })];
    const candidate = [
      makeCleanRun({
        replyDelayMs: { p50: 1750, p90: 2010, n: 4 },
        perceivedDelayMs: { p50: 1290, p90: 1720 },
        turnDelaysMs: [1810, 1750, 1740, 1720],
        vsHuman: makeVsHuman(6),
      }),
    ];

    const result = evaluateVoiceCanary(baseline, candidate, {
      baselineLabel: 'prod-v28',
      candidateLabel: 'canary-v29-6flags',
    });

    expect(result.decision).toBe('promote');
    expect(result.findings).toHaveLength(0);
    expect(result.diagnosticTags).toHaveLength(0);
    expect(result.candidate.gatePassed).toBe(17);
    expect(result.candidate.gateTotal).toBe(17);
    expect(result.candidate.audibleFalseStarts).toBe(0);

    const p50Delta = result.deltas.find((d) => d.metric === 'replyDelayMs.p50');
    expect(p50Delta?.delta).toBe(-109);
    expect(p50Delta?.improved).toBe(true);

    const vsHumanDelta = result.deltas.find((d) => d.metric === 'vsHuman');
    expect(vsHumanDelta?.delta).toBe(1);
    expect(vsHumanDelta?.improved).toBe(true);
    expect(result.summaryMarkdown).toContain('**PROMOTE**');
    expect(result.summaryMarkdown).toContain('-109 ms');
  });

  it('rolls back the real PREEMPTIVE_SUBSECOND_BRIDGE latency regression (1789->2554 ms p50)', () => {
    const baseline = [makeCleanRun({ replyDelayMs: { p50: 1789, p90: 2100, n: 4 } })];
    const candidate = [
      makeCleanRun({
        replyDelayMs: { p50: 2554, p90: 2920, n: 4 },
        perceivedDelayMs: { p50: 2190, p90: 2680 },
      }),
    ];

    const result = evaluateVoiceCanary(baseline, candidate);

    expect(result.decision).toBe('rollback');
    expect(result.diagnosticTags).toContain('latency_p50_regression');
    expect(result.diagnosticTags).toContain('latency_p50_ceiling');
    expect(result.diagnosticTags).toContain('latency_p90_regression');
    expect(result.summaryMarkdown).toContain('**ROLLBACK**');
  });

  it('rolls back HUMAN_DELIGHT_PRESENCE double-stack + T4 hold bloat (filledPauses 4.5, T4 +850 ms, p50 2201 ms)', () => {
    const baseline = [
      makeCleanRun({
        replyDelayMs: { p50: 1789, p90: 2040, n: 4 },
        turnDelaysMs: [1810, 1789, 1770, 1760],
      }),
    ];
    const candidate = [
      makeCleanRun({
        replyDelayMs: { p50: 2201, p90: 2610, n: 4 },
        turnDelaysMs: [1860, 2120, 2201, 2610],
        humanness: {
          turns: 5,
          wordsPerTurn: { p25: 8, p50: 18, p75: 38 },
          questionEndRate: 0.15,
          selfRepairRate: 0.12,
          filledPausesPer100Words: 4.5,
          disagreeRate: 0,
          markupArtifactRate: 0,
        },
      }),
    ];

    const result = evaluateVoiceCanary(baseline, candidate);

    expect(result.decision).toBe('rollback');
    expect(result.diagnosticTags).toContain('hesitation_double_stack');
    expect(result.diagnosticTags).toContain('t4_hold_bloat');
    expect(result.diagnosticTags).toContain('latency_p50_regression');
    expect(result.diagnosticTags).toContain('latency_p50_ceiling');
  });

  it('holds on empty 0-run cohort and never promotes without sufficient evidence', () => {
    const baseline = [makeCleanRun()];
    const emptyResult = evaluateVoiceCanary(baseline, []);

    expect(emptyResult.decision).toBe('hold');
    expect(emptyResult.diagnosticTags).toEqual(['insufficient_evidence']);
    expect(emptyResult.candidateRuns).toBe(0);

    const underMinRuns = evaluateVoiceCanary(baseline, [makeCleanRun()], { minRuns: 2 });
    expect(underMinRuns.decision).toBe('hold');
    expect(underMinRuns.diagnosticTags).toEqual(['insufficient_evidence']);
  });

  it('holds when all candidate runs have invalid caller audio timing', () => {
    const baseline = [makeCleanRun()];
    const untimed = [
      makeCleanRun({
        callerAudio: { runs: 1, timingInvalid: [{ file: 'run.json', maxRatio: 2.1 }] },
        replyDelayMs: 'timing invalid',
        perceivedDelayMs: 'timing invalid',
        audibleFalseStarts: 'timing invalid',
      }),
    ];

    const result = evaluateVoiceCanary(baseline, untimed);
    expect(result.decision).toBe('hold');
    expect(result.diagnosticTags).toContain('timing_invalid');
  });

  it.each([
    [
      'gating predicate drop',
      { gate: { passed: 16, total: 17, failedPredicates: ['no-markup'] } },
      'gate_predicate_failure',
    ],
    ['audible false start', { audibleFalseStarts: 1 }, 'audible_false_start'],
    ['markup leak in captions', { markupInCaptions: 1 }, 'markup_leak'],
    [
      'phantom echo caption',
      { echo: { phantomCallerCaptions: 1, selfInterruptions: 0 } },
      'phantom_echo',
    ],
    [
      'agent self-interruption',
      { echo: { phantomCallerCaptions: 0, selfInterruptions: 1 } },
      'self_interruption',
    ],
    ['therapist register hit', { therapistRate: 0.25 }, 'therapist_register'],
    [
      'STT WER regression from clean baseline',
      { stt: { edits: 6, refWords: 60, wer: 0.1 } },
      'stt_wer_regression',
    ],
  ] as const)(
    'immediately rolls back on hard invariant failure: %s',
    (_label, candidateOverrides, expectedTag) => {
      const result = evaluateVoiceCanary([makeCleanRun()], [makeCleanRun(candidateOverrides)]);
      expect(result.decision).toBe('rollback');
      expect(result.diagnosticTags).toContain(expectedTag);
    }
  );

  it('does not falsely roll back STT WER when baseline already had noisy talk-over WER', () => {
    const baseline = [makeCleanRun({ stt: { edits: 7, refWords: 77, wer: 0.091 } })];
    const candidate = [makeCleanRun({ stt: { edits: 7, refWords: 77, wer: 0.088 } })];

    const result = evaluateVoiceCanary(baseline, candidate);
    expect(result.decision).toBe('promote');
    expect(result.diagnosticTags).not.toContain('stt_wer_regression');
  });

  it('rolls back on backchannel step-on (0.5) and slow barge-in yield (650 ms)', () => {
    const stepOn = evaluateVoiceCanary(
      [makeCleanRun()],
      [makeCleanRun({ presence: { bcSteppedOnRate: 0.5, bcPerMinListening: 5.0 } })]
    );
    expect(stepOn.decision).toBe('rollback');
    expect(stepOn.diagnosticTags).toContain('backchannel_step_on');

    const slowBargeInDirect = evaluateVoiceCanary(
      [makeCleanRun()],
      [makeCleanRun({ bargeInYieldMs: 650 })]
    );
    expect(slowBargeInDirect.decision).toBe('rollback');
    expect(slowBargeInDirect.diagnosticTags).toContain('barge_in_slow_yield');

    const slowBargeInTalkOver = evaluateVoiceCanary(
      [makeCleanRun()],
      [
        makeCleanRun({
          temporalPhysics: undefined,
          talkOver: { interrupts: 1, interruptYielded: 1, interruptStopMs: { p50: 650 } },
        }),
      ]
    );
    expect(slowBargeInTalkOver.decision).toBe('rollback');
    expect(slowBargeInTalkOver.diagnosticTags).toContain('barge_in_slow_yield');
  });

  it('rolls back on missed barge-in yield and mid-turn pause cut-off', () => {
    const missedYield = evaluateVoiceCanary(
      [makeCleanRun()],
      [
        makeCleanRun({
          talkOver: { interrupts: 2, interruptYielded: 1, interruptStopMs: { p50: 210 } },
        }),
      ]
    );
    expect(missedYield.decision).toBe('rollback');
    expect(missedYield.diagnosticTags).toContain('barge_in_missed_yield');

    const cutoff = evaluateVoiceCanary(
      [makeCleanRun()],
      [makeCleanRun({ temporalPhysics: { turnTiming: { prematureCutoffRate: 0.25 } } })]
    );
    expect(cutoff.decision).toBe('rollback');
    expect(cutoff.diagnosticTags).toContain('mid_turn_cutoff');
  });

  it('diagnoses cold_pod_t1_spike and humanness ratchet drops across multi-scenario cohorts', () => {
    const coldPod = evaluateVoiceCanary(
      [
        makeCleanRun({
          replyDelayMs: { p50: 1500, p90: 1900 },
          turnDelaysMs: [1600, 1500, 1480, 1520],
        }),
      ],
      [
        makeCleanRun({
          replyDelayMs: { p50: 1520, p90: 2100 },
          turnDelaysMs: [3200, 1450, 1490, 1510],
        }),
      ]
    );
    expect(coldPod.decision).toBe('hold');
    expect(coldPod.diagnosticTags).toContain('cold_pod_t1_spike');

    // Multi-scenario cohort: one failing scenario must not be masked by two passing scenarios
    const multiBaseline = [
      makeCleanRun({ scenario: 'long-day' }),
      makeCleanRun({ scenario: 'talk-over' }),
      makeCleanRun({ scenario: 'hard-ground' }),
    ];
    const multiCandidate = [
      makeCleanRun({ scenario: 'long-day' }),
      makeCleanRun({ scenario: 'talk-over', markupInCaptions: 1 }),
      makeCleanRun({ scenario: 'hard-ground' }),
    ];
    const multiResult = evaluateVoiceCanary(multiBaseline, multiCandidate, { minRuns: 3 });
    expect(multiResult.decision).toBe('rollback');
    expect(multiResult.diagnosticTags).toContain('markup_leak');
    expect(multiResult.candidate.scenarios).toEqual(['hard-ground', 'long-day', 'talk-over']);

    // Auto-derives vsHuman from humanness when vsHuman map is omitted
    const derived = evaluateVoiceCanary(
      [makeCleanRun({ vsHuman: null })],
      [makeCleanRun({ vsHuman: null })]
    );
    expect(derived.candidate.vsHumanTotal).toBe(8);
    expect(derived.candidate.vsHumanPassed).toBe(8);
    expect(DEFAULT_CANARY_THRESHOLDS.filledPausesMax).toBe(4.0);
  });
});
