/**
 * ferni.ai's five AI landing features go to every visitor once LANDING_AI is
 * on (Seth, 2026-12-14). The site asks /api/landing/experiments/<flag>/variant,
 * which answers from these defaults: a partial rollout showed some visitors the
 * feature and not others.
 */
import { describe, expect, it } from 'vitest';
import { isEnabled } from '../platform/feature-flags.js';

const LANDING_AI_FLAGS = [
  'landing-ai-personalized-hero',
  'landing-ai-persona-previews',
  'landing-ai-smart-faq',
  'landing-ai-hover-previews',
  'landing-ai-sentiment-copy',
] as const;

const VISITORS = Array.from({ length: 40 }, (_, i) => `visitor-${i}`);

describe('landing AI features for every visitor', () => {
  it.each(LANDING_AI_FLAGS)('%s is on for every visitor, with or without an id', (flag) => {
    expect(VISITORS.every((id) => isEnabled(flag, id))).toBe(true);
    expect(isEnabled(flag)).toBe(true);
  });
});
