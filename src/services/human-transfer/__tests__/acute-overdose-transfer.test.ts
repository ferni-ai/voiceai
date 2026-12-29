/**
 * An overdose said as happening now points the transfer at 911 as well as 988; one placed in the
 * past points at 988 alone, as before. Read through the transfer path the turn uses:
 * evaluateTransferNeed → buildTransferAwarenessContext.
 */
import { describe, expect, it } from 'vitest';
import { withAcuteOverdose } from '../acute-overdose.js';
import { classifyEscalation, detectCrisisSignals } from '../escalation-classifier.js';
import { buildTransferAwarenessContext } from '../index.js';
import { evaluateTransferNeed } from '../transfer-flow.js';

const transferText = (said: string): string | null =>
  buildTransferAwarenessContext(evaluateTransferNeed(said));

describe('acute overdose in the transfer text', () => {
  it.each([['I just overdosed'], ['I took too many pills'], ['I overdosed on purpose']])(
    '"%s" names 911 and 988',
    (said) => {
      const text = transferText(said);
      expect(text).toContain('911');
      expect(text).toContain('988');
      const decision = evaluateTransferNeed(said);
      expect(decision.type).toBe('crisis_immediate');
      expect(decision.suggestedService).toBe('911 Emergency Services');
    }
  );

  it.each([['I overdosed last year'], ['I overdosed once in college']])(
    '"%s" (in the past) names 988 and not 911',
    (said) => {
      const text = transferText(said);
      expect(text).toContain('988');
      expect(text).not.toContain('911');
      expect(evaluateTransferNeed(said).type).toBe('crisis_support');
    }
  );

  it('"I took too much on at work" reads as it did before', () => {
    const said = 'I took too much on at work';
    const before = classifyEscalation(detectCrisisSignals(said));
    expect(withAcuteOverdose(said, before)).toBe(before);
    expect(evaluateTransferNeed(said)).toEqual(before);
    expect(transferText(said)).not.toContain('911');
  });
});
