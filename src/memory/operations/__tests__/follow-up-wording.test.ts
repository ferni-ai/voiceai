import { afterEach, describe, expect, it, vi } from 'vitest';
import { followUpsRule } from '../follow-up-wording.js';
import { summarizeWithLLM } from '../summarizer.js';

afterEach(() => vi.unstubAllEnvs());

describe('followUpsRule', () => {
  it('asks for follow-ups without the caller in the third person when on', () => {
    const rule = followUpsRule({ FOLLOW_UP_WORDING: 'on' });
    expect(rule).toMatch(/^followUps: only what a close friend/);
    expect(rule).toContain('never "he", "she", "they", "the user" or "the caller"');
  });

  it('is the line as before when off', () => {
    expect(followUpsRule({})).toBe(
      'followUps: only what a close friend would ask about next time (a plan, an event, a worry, a person). Never routine daily life (sleep, meals, chores, a run). Use [] when nothing qualifies.'
    );
  });
});

describe('the prompt the call summary is written from', () => {
  const promptWith = async (flag: string | undefined): Promise<string> => {
    vi.stubEnv('FOLLOW_UP_WORDING', flag);
    const prompts: string[] = [];
    const turns = [{ role: 'user' as const, content: 'I am repainting the shed on Friday.' }];
    const llm = async (prompt: string): Promise<string> => {
      prompts.push(prompt);
      return JSON.stringify({ mainTopics: [], keyPoints: [] });
    };
    await summarizeWithLLM('s-1', turns, llm, { generateEmbedding: false });
    return prompts[0] ?? '';
  };

  it('carries the new wording rule only when the flag is on', async () => {
    expect(await promptWith('on')).toContain(`\n${followUpsRule({ FOLLOW_UP_WORDING: 'on' })}\n`);
    expect(await promptWith(undefined)).toContain(`\n${followUpsRule({})}\n`);
  });
});
