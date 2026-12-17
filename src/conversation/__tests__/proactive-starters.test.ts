import { describe, expect, it } from 'vitest';

import type { PersonaConfig } from '../../personas/types.js';
import { generateProactiveOpener, type OpenerContext } from '../proactive-starters.js';

const PERSONA = {
  id: 'ferni',
  name: 'Ferni',
  displayName: 'Ferni',
  voice: { voiceId: 'v', speed: 1 },
} as unknown as PersonaConfig;

const ISOLATED_NAME = /<break[^>]*\/>\s*Seth!\s*<break/i;
const BROKEN_COMMA_BANG = /Seth,\s*!/i;

function contexts(userName: string): OpenerContext[] {
  const now = Date.now();
  return [
    { isReturningUser: true, userName, lastConversationDate: new Date(now - 2 * 3600_000) },
    { isReturningUser: true, userName, lastConversationDate: new Date(now - 3 * 86400_000) },
    { isReturningUser: true, userName, lastConversationDate: new Date(now - 45 * 86400_000) },
    {
      isReturningUser: true,
      userName,
      goals: [{ id: 'g1', name: 'running', type: 'fitness', status: 'active' } as never],
    },
    { isReturningUser: true, userName, primaryConcerns: ['sleep'] },
    { isReturningUser: true, userName, lastConversationSummary: 'We talked about your job.' },
    { isReturningUser: true, userName, openQuestions: ['that meeting'] },
    { isReturningUser: true, userName, upcomingEvents: ['your presentation'] },
    {
      isReturningUser: true,
      userName,
      pendingIntentions: [
        {
          id: 'i1',
          intention: 'call Sarah',
          statedAt: new Date(now - 12 * 3600_000).toISOString(),
        } as never,
      ],
    },
  ];
}

describe('proactive-starters name integration', () => {
  it('integrates the caller name naturally without standalone break/exclamation isolation', () => {
    for (const ctx of contexts('Seth')) {
      const opener = generateProactiveOpener(PERSONA, ctx);
      expect(opener.greeting, opener.type).not.toMatch(ISOLATED_NAME);
      expect(opener.greeting, opener.type).not.toMatch(BROKEN_COMMA_BANG);
    }
  });

  it('normalizes ALL-CAPS stored names before speaking', () => {
    for (const ctx of contexts('SETH')) {
      const opener = generateProactiveOpener(PERSONA, ctx);
      expect(opener.greeting, opener.type).not.toContain('SETH');
    }
  });
});
