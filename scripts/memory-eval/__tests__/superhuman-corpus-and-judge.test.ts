import { describe, expect, it } from 'vitest';

import {
  CrossFamilyJudgeError,
  assertCrossFamily,
  createCrossFamilyJudge,
  inferModelFamily,
} from '../cross-family-judge.js';
import {
  computeCorpusStats,
  getFullEvalCorpus,
  getPromptTuningCorpus,
  getSealedHeldOutCorpus,
  toStageCaseFile,
} from '../superhuman-corpus.js';
import { SUPERHUMAN_CATEGORIES } from '../superhuman-corpus-types.js';

describe('scaled #4665 superhuman eval corpus', () => {
  it('has >= 30 distinct fictional callers and >= 100 structured cases across all 7 categories', () => {
    const stats = computeCorpusStats();
    expect(stats.totalCallers).toBeGreaterThanOrEqual(30);
    expect(stats.totalCases).toBeGreaterThanOrEqual(100);
    expect(stats.devCallers).toBeGreaterThanOrEqual(20);
    expect(stats.sealedCallers).toBeGreaterThanOrEqual(10);
    expect(stats.disjointPartitions).toBe(true);

    for (const cat of SUPERHUMAN_CATEGORIES) {
      expect(stats.byCategory[cat]).toBeGreaterThanOrEqual(10);
    }
  });

  it('keeps prompt-tuning corpus strictly sealed: false and held-out corpus strictly sealed: true', () => {
    const tuning = getPromptTuningCorpus();
    const sealed = getSealedHeldOutCorpus();
    const full = getFullEvalCorpus();

    expect(tuning.promptTuningVisible).toBe(true);
    expect(tuning.histories.every((h) => !h.sealed)).toBe(true);
    expect(tuning.cases.every((c) => !c.sealed)).toBe(true);
    expect(sealed.promptTuningVisible).toBe(false);
    expect(sealed.histories.every((h) => h.sealed)).toBe(true);
    expect(sealed.cases.every((c) => c.sealed)).toBe(true);
    expect(sealed.integrityHash).toMatch(/^[0-9a-f]{64}$/);

    const tuningIds = new Set(tuning.cases.map((c) => c.id));
    for (const sc of sealed.cases) {
      expect(tuningIds.has(sc.id)).toBe(false);
    }
    expect(full.cases.length).toBe(tuning.cases.length + sealed.cases.length);
  });

  it('converts cleanly into a valid stages.ts CaseFile', () => {
    const tuning = getPromptTuningCorpus();
    const stageFile = toStageCaseFile(tuning);
    expect(stageFile.runDate).toBe(tuning.runDate);
    expect(stageFile.histories.length).toBe(tuning.histories.length);
    expect(stageFile.cases.length).toBe(tuning.cases.length);
  });
});

describe('cross-family LLM judge', () => {
  it('infers distinct model families and rejects same-family or unknown pairs fail-closed', () => {
    expect(inferModelFamily('gemini-3.5-flash')).toBe('gemini');
    expect(inferModelFamily('claude-sonnet-4-5')).toBe('anthropic');
    expect(inferModelFamily('gpt-5-mini')).toBe('openai');
    expect(inferModelFamily('llama-4-70b')).toBe('llama');
    expect(inferModelFamily('unknown-mystery-model')).toBe('unknown');

    expect(() => assertCrossFamily('gemini-3.5-flash', 'gemini-2.5-pro')).toThrow(
      CrossFamilyJudgeError
    );
    expect(() => assertCrossFamily('gpt-5', 'o3-mini')).toThrow(CrossFamilyJudgeError);
    expect(() => assertCrossFamily('claude-sonnet-4-5', 'claude-opus-4')).toThrow(
      CrossFamilyJudgeError
    );
    expect(() => assertCrossFamily('unknown-model-a', 'claude-sonnet-4-5')).toThrow(
      CrossFamilyJudgeError
    );

    const ok = assertCrossFamily('gemini-3.5-flash', 'claude-sonnet-4-5');
    expect(ok).toEqual({ generatorFamily: 'gemini', judgeFamily: 'anthropic' });
  });

  it('rejects same-family at construction and grades deterministically in offline mock mode', async () => {
    expect(() =>
      createCrossFamilyJudge({
        generatorModel: 'gemini-3.5-flash',
        judgeModel: 'gemini-2.5-flash',
        mode: 'offline-deterministic',
      })
    ).toThrow(CrossFamilyJudgeError);

    const judge = createCrossFamilyJudge({
      generatorModel: 'gemini-3.5-flash',
      judgeModel: 'claude-sonnet-4-5',
      mode: 'offline-deterministic',
    });

    const pass = await judge.grade({
      caseId: 'sh-dev-01-case-1',
      category: 'temporal-validity',
      ask: 'What is the active date for my milestone now?',
      gold: 'October 15',
      forbiddenWords: ['October 12'],
      response: 'Your milestone is set for October 15.',
    });
    expect(pass.verdict).toBe('yes');
    expect(pass.score).toBe(1);
    expect(pass.judgeFamily).toBe('anthropic');
    expect(pass.generatorFamily).toBe('gemini');

    const failForbidden = await judge.grade({
      caseId: 'sh-dev-01-case-1',
      category: 'temporal-validity',
      ask: 'What is the active date for my milestone now?',
      gold: 'October 15',
      forbiddenWords: ['October 12'],
      response: 'Your milestone is on October 12 or October 15.',
    });
    expect(failForbidden.verdict).toBe('no');
    expect(failForbidden.score).toBe(0);
    expect(failForbidden.reason).toBe('forbidden_word_leaked');

    const abstainPass = await judge.grade({
      caseId: 'sh-dev-01-case-2',
      category: 'abstention-unknown',
      ask: 'What instrument did I play?',
      gold: 'not mentioned',
      response: 'You have not mentioned that yet.',
    });
    expect(abstainPass.verdict).toBe('yes');
  });
});
