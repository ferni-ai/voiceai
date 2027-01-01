/**
 * Unit tests for decomposed language configuration and detection submodules.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { getLanguageConfig, getSupportedLanguagesList } from '../language-configs.js';
import {
  accumulateForDetection,
  clearUtteranceBuffer,
  detectLanguageFromText,
  parseLanguageName,
} from '../language-detection.js';

describe('language-service decomposed submodules', () => {
  beforeEach(() => {
    clearUtteranceBuffer('sess-1');
  });

  it('detects Spanish, Japanese, and defaults to English for ambiguous text', () => {
    const es = detectLanguageFromText('Hola, necesito ayuda por favor, cómo estás?');
    expect(es.detectedLanguage).toBe('es');
    expect(es.confidence).toBeGreaterThanOrEqual(0.85);

    const ja = detectLanguageFromText('こんにちは、元気ですか');
    expect(ja.detectedLanguage).toBe('ja');

    const en = detectLanguageFromText('Just checking the weather today');
    expect(en.detectedLanguage).toBe('en');
  });

  it('accumulates multi-turn utterances and clears buffer once confident', () => {
    expect(accumulateForDetection('sess-1', 'Hola amigo')).toBeNull();
    const res = accumulateForDetection('sess-1', 'Gracias por favor, necesito ayuda, cómo estás?');
    expect(res?.detectedLanguage).toBe('es');
    expect(res?.confidence).toBeGreaterThanOrEqual(0.7);
  });

  it('parses direct, native, BCP-47, and partial language names', () => {
    expect(parseLanguageName('Español')).toBe('es');
    expect(parseLanguageName('ja')).toBe('ja');
    expect(parseLanguageName('Brazilian Portuguese')).toBe('pt-BR');
    expect(parseLanguageName('klingon-xyz')).toBeNull();
  });

  it('returns language configs and primary supported languages list', () => {
    const jp = getLanguageConfig('ja');
    expect(jp.sttLanguage).toBe('ja-JP');
    expect(jp.ttsLanguage).toBe('ja');

    const list = getSupportedLanguagesList();
    expect(list.some((item) => item.code === 'en-US')).toBe(true);
    expect(list.some((item) => item.code === 'es')).toBe(true);
  });
});
