/**
 * The offline write path longmem.ts uses (worker-write.ts): fastCapture's real gate, then the
 * extraction worker's real processJob, with every model call answered by the given model and
 * the facts kept as dynamic_facts would hold them. Fictional lines.
 */
import { describe, expect, it } from 'vitest';
import { factDocId } from '../../../src/memory/dynamic/extraction-firestore-docs.js';
import { factWriter, type WrittenFacts } from '../worker-write.js';

const SAID = "My dog Biscuit had surgery on Tuesday and I'm really worried about him.";
const AT = new Date('2026-01-06T18:00:00Z');

/** A model that finds the caller and stores one fact from the line, recording every prompt. */
function stubModel(prompts: string[]): (prompt: string) => Promise<string | null> {
  return (prompt) => {
    prompts.push(prompt);
    if (prompt.startsWith('You are an expert at identifying entities')) {
      return Promise.resolve(
        JSON.stringify([{ name: 'User', type: 'person', attributes: {}, confidence: 0.9 }])
      );
    }
    if (prompt.startsWith('You are extracting factual information')) {
      return Promise.resolve(
        JSON.stringify([
          {
            entityName: 'User',
            factType: 'state',
            key: 'dog',
            value: 'Biscuit had surgery',
            confidence: 0.9,
          },
        ])
      );
    }
    return Promise.resolve('no change'); // self-questioning: not JSON, so the facts stand
  };
}

describe('factWriter', () => {
  it('writes what the real worker extracts, dated at the call, keyed as dynamic_facts', async () => {
    const facts: WrittenFacts = new Map();
    const prompts: string[] = [];
    await factWriter('memeval-ww-1', facts, stubModel(prompts))('memeval-ww-1-s1', 0, SAID, AT);

    expect(facts.size).toBe(1);
    expect(facts.get(factDocId('User', 'dog', 'Biscuit had surgery'))).toMatchObject({
      entityName: 'User',
      key: 'dog',
      value: 'Biscuit had surgery',
      extractedAt: AT.toISOString(),
      sessionId: 'memeval-ww-1-s1',
    });
  });

  it('sends every model call to the given model, the line inside the fact prompt', async () => {
    const prompts: string[] = [];
    await factWriter('memeval-ww-2', new Map(), stubModel(prompts))('memeval-ww-2-s1', 0, SAID, AT);
    const factPrompt = prompts.find((p) => p.startsWith('You are extracting factual information'));
    expect(prompts[0]).toMatch(/^You are an expert at identifying entities/);
    expect(factPrompt).toContain(`Transcript:\n"${SAID}"`);
  });

  it('skips a line the live gate skips: no model call, nothing written', async () => {
    const facts: WrittenFacts = new Map();
    const prompts: string[] = [];
    await factWriter('memeval-ww-3', facts, stubModel(prompts))(
      'memeval-ww-3-s1',
      0,
      'ok thanks',
      AT
    );
    expect([prompts.length, facts.size]).toEqual([0, 0]);
  });

  it('writes nothing, and does not throw, when the model has no reply', async () => {
    const facts: WrittenFacts = new Map();
    const none = (): Promise<null> => Promise.resolve(null);
    await factWriter('memeval-ww-4', facts, none)('memeval-ww-4-s1', 0, SAID, AT);
    expect(facts.size).toBe(0);
  });
});
