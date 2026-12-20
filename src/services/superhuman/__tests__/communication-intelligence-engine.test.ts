import { describe, expect, it } from 'vitest';
import {
  analyzeAssertiveness,
  analyzeMessage,
  analyzeWarmthCompetence,
  assessFaceThreat,
  detectGottmanPatterns,
  translateToNVC,
} from '../communication-intelligence-engine.js';

describe('communication-intelligence-engine', () => {
  it('classifies aggressive, passive, and assertive messages accurately', () => {
    expect(
      analyzeAssertiveness('You always ignore what I told you, you need to listen.').level
    ).toBe('aggressive');
    expect(analyzeAssertiveness('Sorry to bother, maybe if you want, no big deal.').level).toBe(
      'passive'
    );
    expect(analyzeAssertiveness('I would like to align on our plan together.').level).toBe(
      'assertive'
    );
  });

  it('scores warmth and competence into Fiske quadrants', () => {
    const res = analyzeWarmthCompetence(
      'Thank you, I really appreciate your support — based on the data and research, our strategy delivers great results.'
    );
    expect(res.quadrant).toBe('admired');
    expect(res.warmth).toBeGreaterThan(0.6);
    expect(res.competence).toBeGreaterThan(0.6);
  });

  it('detects face threats and Gottman Four Horsemen patterns', () => {
    const msg = "You're wrong and you always make excuses, whatever.";
    const face = assessFaceThreat(msg);
    const gottman = detectGottmanPatterns(msg);
    expect(face.positive).toBeGreaterThan(0.2);
    expect(gottman.detected).toEqual(expect.arrayContaining(['criticism', 'contempt']));
  });

  it('translates complaints into structured NVC statements', () => {
    const nvc = translateToNVC({
      situation: 'You are always late when we plan time together and I feel alone',
    });
    expect(nvc.feeling).toBe('disconnected');
    expect(nvc.need).toBe('connection');
    expect(nvc.fullStatement).toContain('Would you be willing to');
  });

  it('aggregates full message analysis with capped top-5 suggestions', () => {
    const analysis = analyzeMessage(
      'user_1',
      "You're wrong, you always say whatever, you need to finish this by tomorrow."
    );
    expect(analysis.userId).toBe('user_1');
    expect(analysis.suggestions.length).toBeLessThanOrEqual(5);
    expect(analysis.gottmanPatterns.length).toBeGreaterThan(0);
    expect(analysis.predictedResponse.defensiveness).toBeGreaterThan(0.4);
  });
});
