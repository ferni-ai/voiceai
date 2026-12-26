import { describe, expect, it } from 'vitest';
import { AUDIO_DIMENSIONS, mergeVerdict } from '../audio-judge.mjs';
import { formatAudioAndCandorSection } from '../bth-audio-dimensions.mjs';
import { assemble, DIMENSIONS, evalValues, reviewedValues } from '../scorecard.mjs';

describe('BTH blind audio and candor scorecard dimensions', () => {
  it('registers every audio-judge dimension plus candor in scorecard DIMENSIONS with human=3 and target=4', () => {
    for (const dim of [...Object.keys(AUDIO_DIMENSIONS), 'candor']) {
      expect(DIMENSIONS[dim]).toBeDefined();
      expect(DIMENSIONS[dim].better).toBe('higher');
      expect(DIMENSIONS[dim].human?.value).toBe(3);
      expect(DIMENSIONS[dim].target.value).toBe(4);
    }
  });

  it('extracts merged audio-judge scores and candor in evalValues while preserving null voiceReactions', () => {
    const merged = mergeVerdict(
      {
        scores: {
          feltUnderstood: 4,
          feltValidated: 4,
          feltCaredFor: 5,
          callbackTact: 4,
          candor: 4.5,
        },
      },
      {
        scores: {
          voiceHuman: 4,
          voiceTiming: 4.5,
          voiceProsody: 3.5,
          voiceReactions: null,
        },
        evidence: { voiceHuman: '00:18 natural pacing' },
      },
      'gemini-pro'
    );

    const vals = evalValues({ meta: {} }, merged, {});
    expect(vals.candor).toBe(4.5);
    expect(vals.voiceHuman).toBe(4);
    expect(vals.voiceTiming).toBe(4.5);
    expect(vals.voiceProsody).toBe(3.5);
    expect(vals.voiceReactions).toBeNull();
  });

  it('extracts blind audio and candor scores in reviewedValues and assembles medians and trends', () => {
    const prodCall = {
      metrics: { callerTurns: 6, callerTalkShare: 0.62, fallbacks: {} },
      judge: {
        scores: {
          feltUnderstood: 4,
          candor: 4,
          voiceHuman: 4.5,
          voiceTiming: 3.5,
          voiceProsody: 4,
          voiceReactions: 4,
        },
      },
    };
    const vals = reviewedValues(prodCall);
    expect(vals.candor).toBe(4);
    expect(vals.voiceHuman).toBe(4.5);
    expect(vals.voiceTiming).toBe(3.5);

    const card = assemble(
      [
        { date: '2026-12-19', side: 'prodReal', values: vals },
        {
          date: '2026-12-20',
          side: 'devEval',
          values: {
            candor: 3.5,
            voiceHuman: 4,
            voiceTiming: 4.5,
            voiceProsody: 3.5,
            voiceReactions: null,
          },
        },
      ],
      { overall: null, byDate: {} },
      { windowDays: 14, sources: { callReviewDays: 1, evalRuns: 1, panelReports: 0 } }
    );

    expect(card.dimensions.voiceHuman.current.prodReal).toEqual({ value: 4.5, n: 1 });
    expect(card.dimensions.voiceHuman.current.devEval).toEqual({ value: 4, n: 1 });
    expect(card.dimensions.voiceReactions.current.devEval).toBeNull();
    expect(card.dimensions.candor.trend).toEqual([
      { date: '2026-12-19', prodReal: 4, devEval: null },
      { date: '2026-12-20', prodReal: null, devEval: 3.5 },
    ]);

    const md = formatAudioAndCandorSection(card);
    expect(md).toContain('## Blind Audio & Candor Scoreboard (14-day window)');
    expect(md).toContain('| `voiceHuman` | 4.50 (n=1) | 4.00 (n=1) | 3 | >= 4 | MET |');
    // ProdReal (3.50) takes precedence over devEval (4.50) for verdict status
    expect(md).toContain('| `voiceTiming` | 3.50 (n=1) | 4.50 (n=1) | 3 | >= 4 | BELOW TARGET |');
    expect(md).toContain('| `candor` | 4.00 (n=1) | 3.50 (n=1) | 3 | >= 4 | MET |');
  });

  it('reports NO DATA cleanly when no blind audio scores have been collected yet', () => {
    const emptyCard = assemble(
      [],
      { overall: null, byDate: {} },
      { windowDays: 7, sources: { callReviewDays: 0, evalRuns: 0, panelReports: 0 } }
    );
    const md = formatAudioAndCandorSection(emptyCard);
    expect(md).toContain('## Blind Audio & Candor Scoreboard (7-day window)');
    expect(md).toContain('| `voiceHuman` | - | - | 3 | >= 4 | NO DATA |');
    expect(md).toContain('| `voiceReactions` | - | - | 3 | >= 4 | NO DATA |');
  });
});
