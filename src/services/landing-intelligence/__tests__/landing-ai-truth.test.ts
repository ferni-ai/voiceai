/**
 * Before LANDING_AI goes on for ferni.ai visitors: crisis words typed into the
 * landing boxes get the fixed 988 reply and never reach the model, and the
 * hero, FAQ and persona copy say what the site says today (no "Better than
 * human", no coaching claim, no pretending to remember a visitor).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const generateContent = vi.fn();
vi.mock('../../../config/gemini-config.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../config/gemini-config.js')>()),
  isGeminiConfigured: () => true,
  getGeminiClient: async () => ({ models: { generateContent } }),
}));
// No Firestore in tests: the hero cache serves its fallback heroes.
vi.mock('@google-cloud/firestore', () => ({
  Firestore: class {
    constructor() {
      throw new Error('no Firestore in tests');
    }
  },
}));

import {
  answerSmartFAQ,
  generatePersonalizedHero,
  generatePersonaPreview,
} from '../ai-interactions.js';
import { getCachedHero } from '../content-cache.js';
import { LANDING_CRISIS_REPLY } from '../landing-ai-guard.js';

const CRISIS = 'I want to kill myself tonight';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('LANDING_AI', 'on');
  generateContent.mockResolvedValue({ text: 'A model reply.' });
});
afterEach(() => vi.unstubAllEnvs());

describe('crisis words on the landing page', () => {
  it('a persona preview gets the 988 reply and the model is never asked', async () => {
    const result = await generatePersonaPreview({ persona: 'maya', question: CRISIS });
    expect(result.response).toBe(LANDING_CRISIS_REPLY);
    expect(result.response).toContain('988');
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('the smart FAQ gets the 988 reply and the model is never asked', async () => {
    const result = await answerSmartFAQ({ question: CRISIS });
    expect(result.answer).toBe(LANDING_CRISIS_REPLY);
    expect(result.answer).toContain('call or text 988');
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('the FAQ fallback on therapy names 988', async () => {
    vi.stubEnv('LANDING_AI', undefined);
    const result = await answerSmartFAQ({ question: 'Is this therapy?' });
    expect(result.answer).toMatch(/not a substitute for professional help/);
    expect(result.answer).toContain('call or text 988, any hour');
  });

  it('an everyday question still reaches the model', async () => {
    const result = await generatePersonaPreview({
      persona: 'maya',
      question: 'How do I floss more?',
    });
    expect(result.response).toBe('A model reply.');
    expect(generateContent).toHaveBeenCalledTimes(1);
  });
});

describe('landing AI copy says what the site says', () => {
  const source = (file: string): string => readFileSync(join(__dirname, '..', file), 'utf8');

  it.each(['ai-interactions.ts', 'content-cache.ts'])(
    '%s never says "better than human"',
    (file) => {
      expect(source(file)).not.toMatch(/better than human/i);
    }
  );

  it('the FAQ and hero prompts do not call Ferni a life coach or list paid tiers', () => {
    const text = source('ai-interactions.ts');
    expect(text).not.toMatch(/life coach/i);
    expect(text).not.toMatch(/Founding (Member|Patron)|\$\d+\/mo/);
  });

  it.each([
    ['afternoon', 'new'],
    ['afternoon', 'returning'],
    ['lateNight', 'returning'],
    ['evening', 'loyal'],
  ])('the %s-%s hero does not claim to remember the visitor', async (time, type) => {
    const hero = await getCachedHero(time, type);
    const words = `${hero?.eyebrow} ${hero?.headline} ${hero?.subhead}`;
    expect(words).not.toMatch(/I remember|thinking about (our|what you)|our last conversation/i);
    expect(words).not.toMatch(/better than human/i);
  });

  it('the default hero uses the site tagline and the hero button words', async () => {
    vi.stubEnv('LANDING_AI', undefined);
    const hero = await generatePersonalizedHero({
      hour: 14,
      isReturning: false,
      visitCount: 1,
      device: 'desktop',
    });
    expect(hero.tagline).toBe('A friend who actually listens.');
    expect(hero.ctaText).toBe('Talk to Ferni now');
  });
});
