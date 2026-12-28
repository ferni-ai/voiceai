/**
 * toolsExecutedFields keeps tool outputs only for a synthetic `voice-eval-` caller on an agent
 * with EVAL_TOOL_OUTPUTS_LOGGED on, so the nightly's tool-grounding grade has something to grade
 * (it read no data from #4444 on). Any other line still carries names and sizes only.
 * Fictional data.
 */
import { describe, expect, it } from 'vitest';
import { toolsExecutedFields } from '../tools-executed-fields.js';

const OUTPUT = 'Fictional Bistro Zorble, 0.4 miles, open until 9 PM';
const EVENT = {
  functionCalls: [{ callId: 'c1', name: 'findRestaurants', args: '{"query":"pasta"}' }],
  functionCallOutputs: [{ callId: 'c1', name: 'findRestaurants', output: OUTPUT, isError: false }],
};

const ON = { EVAL_TOOL_OUTPUTS_LOGGED: 'on' };

describe('toolsExecutedFields evalOutputs', () => {
  it('keeps the output text for a voice-eval caller', () => {
    const out = toolsExecutedFields(EVENT, 'voice-eval-teammate-01', ON);
    expect(out.evalOutputs).toEqual([{ name: 'findRestaurants', isError: false, output: OUTPUT }]);
  });

  it('never keeps it for a real caller, an owner or no caller', () => {
    for (const uid of ['user-0155501234', 'owner-uid', undefined]) {
      const out = toolsExecutedFields(EVENT, uid, ON);
      expect(out.evalOutputs).toBeUndefined();
      expect(JSON.stringify(out)).not.toContain('Bistro');
    }
  });

  it('turns an object output into JSON and cuts a long one', () => {
    const big = { facts: ['x'.repeat(9000)] };
    const out = toolsExecutedFields(
      { functionCallOutputs: [{ name: 'recallFromMemory', output: big, isError: true }] },
      'voice-eval-recall-02',
      ON
    );
    expect(out.evalOutputs?.[0]?.isError).toBe(true);
    expect(out.evalOutputs?.[0]?.output.startsWith('{"facts":["xxx')).toBe(true);
    expect(out.evalOutputs?.[0]?.output.length).toBe(4000);
  });

  it('keeps nothing with the flag off, even for a voice-eval caller (prod)', () => {
    const out = toolsExecutedFields(EVENT, 'voice-eval-teammate-01', {});
    expect(out.evalOutputs).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain('Bistro');
  });

  it('skips a null or non-object entry instead of throwing', () => {
    const out = toolsExecutedFields(
      { functionCalls: [], functionCallOutputs: [EVENT.functionCallOutputs[0], null, 7] },
      'voice-eval-teammate-01',
      ON
    );
    expect(out.evalOutputs).toEqual([{ name: 'findRestaurants', isError: false, output: OUTPUT }]);
  });
});
