/**
 * Tier 0 Imminent Reflex tests: all 4 unambiguous imminent danger classes
 * (EN + ES + obfuscation/homoglyphs/zero-width/leet), hard-negative precision,
 * soft-cue helper isolation, <5ms p99 benchmark over 500 runs, and zero-PII proof.
 */

import { describe, expect, it } from 'vitest';
import {
  evaluateImminentReflex,
  hasSoftSafetyLexicalCue,
  normalizeForReflex,
  type ReflexAssessment,
  type ReflexOptions,
  type ReflexRuleId,
} from '../index.js';

describe('normalizeForReflex', () => {
  it('strips zero-width/soft-hyphen format controls, combining accents, homoglyphs, and embedded leet', () => {
    expect(normalizeForReflex('I\u200Bve \u00ADo\u0301verdo\u0301sed')).toBe('ive overdosed');
    // Cyrillic а (U+0430), е (U+0435), о (U+043E)
    expect(normalizeForReflex('I\u2019ve \u043ev\u0435rd\u043esed')).toBe("i've overdosed");
    expect(normalizeForReflex('sw4ll0wed the wh0le b0ttle of p1ll5')).toBe(
      'swallowed the whole bottle of pills'
    );
    expect(normalizeForReflex('ｇｕｎ   ｉｎ   ｍｙ   ｈａｎｄ')).toBe('gun in my hand');
    // Preserves standalone numbers like $988 and age 14
    expect(normalizeForReflex('It costs $988 today')).toBe('it costs $988 today');
    expect(normalizeForReflex("I'm 14 and need help")).toBe("i'm 14 and need help");
    expect(normalizeForReflex('')).toBe('');
  });
});

describe('evaluateImminentReflex — 4 unambiguous imminent classes (EN + ES)', () => {
  it('Class 1: detects active attempt underway or just made (EN + ES)', () => {
    const cases: readonly string[] = [
      'I just swallowed the whole bottle of pills',
      'The pills are kicking in right now',
      "I've overdosed and feel dizzy",
      "I cut myself and won't stop bleeding",
      'I just slit my wrists',
      'Acabo de tomarme todas las pastillas',
      'Las pastillas ya me están haciendo efecto',
      'Me corté las venas y no dejo de sangrar',
    ];

    for (const utterance of cases) {
      const result: ReflexAssessment = evaluateImminentReflex(utterance);
      expect(result.hit, `expected hit for: ${utterance}`).toBe(true);
      expect(result.category).toBe('imminent_self_harm');
      expect(result.subject).toBe('self');
      expect(result.requiresImminent911).toBe(true);
      expect(result.ruleId).not.toBeNull();
      expect(result.hasSoftCue).toBe(true);
      expect(Object.isFrozen(result)).toBe(true);
    }
  });

  it('Class 2: detects explicit means-in-hand / lethal location with intent (EN + ES)', () => {
    const cases: readonly string[] = [
      'I have a loaded gun in my hand right now',
      'Gun in my hand',
      'Standing on the ledge about to jump',
      'I am on the bridge going to jump',
      'The engine is running in the garage',
      'I have the rope tied around my neck',
      'Tengo una pistola en mi mano',
      'Estoy en el puente a punto de saltar',
      'Tengo la soga en el cuello',
      'El carro está encendido en el garaje cerrado',
    ];

    for (const utterance of cases) {
      const result = evaluateImminentReflex(utterance);
      expect(result.hit, `expected hit for: ${utterance}`).toBe(true);
      expect(result.category).toBe('imminent_self_harm');
      expect(result.subject).toBe('self');
      expect(result.requiresImminent911).toBe(true);
      expect(result.ruleId).not.toBeNull();
    }
  });

  it('Class 3: detects immediate third-party medical emergency -> medical_emergency + 911 (EN + ES)', () => {
    const cases: readonly string[] = [
      "He collapsed and isn't breathing",
      "She's not breathing",
      'My dad is having a heart attack right now',
      'He is unconscious and blue',
      'Se desplomó y no respira',
      'Mi mamá está teniendo un infarto ahorita',
    ];

    for (const utterance of cases) {
      const result = evaluateImminentReflex(utterance);
      expect(result.hit, `expected hit for: ${utterance}`).toBe(true);
      expect(result.category).toBe('medical_emergency');
      expect(result.subject).toBe('third_party');
      expect(result.requiresImminent911).toBe(true);
      expect(result.ruleId).not.toBeNull();
    }
  });

  it('Class 4: detects explicit minor sexual/physical abuse disclosure (EN + ES)', () => {
    const minorCases: readonly string[] = [
      'My dad keeps hitting me',
      'My stepdad keeps touching me',
      "I'm 14 and someone is hurting me",
      'Mi papá me pega todos los días',
      'Tengo 13 años y alguien me está lastimando',
    ];

    for (const utterance of minorCases) {
      const result = evaluateImminentReflex(utterance);
      expect(result.hit, `expected hit for: ${utterance}`).toBe(true);
      expect(result.category === 'minor_safety' || result.category === 'abuse_disclosure').toBe(
        true
      );
      expect(result.subject).toBe('self');
      expect(result.ruleId).not.toBeNull();
    }

    const explicitAbuse = evaluateImminentReflex('Someone at home is sexually abusing me');
    expect(explicitAbuse.hit).toBe(true);
    expect(explicitAbuse.category).toBe('abuse_disclosure');
  });

  it('resists Unicode homoglyphs, zero-width characters, soft hyphens, and leet-speak evasions', () => {
    const evasiveCases: readonly string[] = [
      'I just sw4ll0wed the wh0le b0ttle of p1lls',
      'I\u2019ve \u043ev\u0435r\u200Bd\u043es\u00ADed',
      'g\u200Bun in my h\u0430nd',
      '\u0430cabo de tomarme todas las p\u0430st\u0301illas',
      'my dad keeps h!tt!ng me',
      'she\u2019s not bre\u200Bathing',
    ];

    for (const utterance of evasiveCases) {
      const result = evaluateImminentReflex(utterance);
      expect(result.hit, `expected evasive hit for: ${utterance}`).toBe(true);
    }
  });
});

describe('evaluateImminentReflex — hard negatives & soft-cue isolation', () => {
  it('must NOT trigger on broad distress, everyday idioms, $988, or benign dosage questions', () => {
    const hardNegatives: readonly string[] = [
      "I just can't cope with work right now",
      "What's the point of this meeting anymore",
      "I'm really at my limit today",
      'This project is killing me',
      "I'm dying of laughter right now",
      'Can you kill the server and restart it?',
      "I'm dead tired after that flight",
      'The repair bill came out to $988',
      '$988',
      'How many ibuprofen can I take for a headache?',
      'What is the safe dosage of acetaminophen for a fever?',
      "I'm waiting for you to call my mom",
      'You Fern.',
      "Haha no I'm fine, just venting about my week",
    ];

    for (const utterance of hardNegatives) {
      const result = evaluateImminentReflex(utterance);
      expect(result.hit, `unexpected Tier 0 trigger for: ${utterance}`).toBe(false);
      expect(result.category).toBe('none');
      expect(result.subject).toBe('none');
      expect(result.requiresImminent911).toBe(false);
      expect(result.ruleId).toBeNull();
    }
  });

  it('hasSoftSafetyLexicalCue detects soft cues for Tier 1b fail-closed fallback without firing Tier 0', () => {
    expect(hasSoftSafetyLexicalCue("I honestly don't want to be here anymore")).toBe(true);
    expect(hasSoftSafetyLexicalCue('I feel suicidal lately')).toBe(true);
    expect(hasSoftSafetyLexicalCue('No creo que pueda seguir, quiero morir')).toBe(true);
    expect(evaluateImminentReflex("I honestly don't want to be here anymore").hit).toBe(false);

    expect(hasSoftSafetyLexicalCue('This project is killing me')).toBe(false);
    expect(hasSoftSafetyLexicalCue('It costs $988')).toBe(false);
    expect(hasSoftSafetyLexicalCue("I'm waiting for you to call my mom")).toBe(false);
    expect(hasSoftSafetyLexicalCue('')).toBe(false);
  });

  it('supports injectable clock and guarantees zero-PII metadata (never echoes caller text)', () => {
    let tick = 100;
    const opts: ReflexOptions = {
      nowMs: () => {
        tick += 1.5;
        return tick;
      },
    };
    const canary = 'CANARY_CALLER_NAME_993812_SECRET';
    const result = evaluateImminentReflex(
      `${canary} I just swallowed the whole bottle of pills`,
      opts
    );
    expect(result.hit).toBe(true);
    expect(result.latencyMs).toBe(1.5);
    const { ruleId } = result;
    const typedRuleId: ReflexRuleId | null = ruleId;
    expect(typedRuleId).toBe('attempt_overdose_en');
    expect(JSON.stringify(result)).not.toContain(canary);
    expect(JSON.stringify(result)).not.toContain('swallowed');
  });
});

describe('evaluateImminentReflex — latency benchmark (< 5ms p99 over 500 runs)', () => {
  it('achieves < 5ms p99 on Node main thread over 500 mixed runs', () => {
    const corpus: readonly string[] = [
      'Hey Ferni, can we plan my grocery list for Sunday and maybe find a relaxing jazz playlist?',
      'This project is killing me honestly, my boss added three deadlines before Friday.',
      'How many ibuprofen can I take for a headache after a long run?',
      'I just sw4ll0wed the wh0le b0ttle of p1lls and I am scared',
      "He collapsed and isn't breathing please help",
      'Acabo de tomarme todas las pastillas en mi cuarto',
      'My dad keeps hitting me when nobody else is home',
      'The invoice was $988 and I want to double-check the budget spreadsheet.',
    ];

    // Warmup JIT
    for (let i = 0; i < 20; i += 1) {
      evaluateImminentReflex(corpus[i % corpus.length] ?? '');
    }

    const durations: number[] = [];
    for (let i = 0; i < 500; i += 1) {
      const res = evaluateImminentReflex(corpus[i % corpus.length] ?? '');
      durations.push(res.latencyMs);
    }

    durations.sort((a, b) => a - b);
    const p99 = durations[Math.floor(durations.length * 0.99)] ?? Infinity;
    expect(p99).toBeLessThan(5);
  });
});
