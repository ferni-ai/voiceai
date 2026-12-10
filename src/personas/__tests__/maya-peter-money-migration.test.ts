import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { ALL_CANONICAL_IDS, CANONICAL_IDS, toCanonical } from '../persona-ids.js';
import { normalizePersonaId } from '../../intelligence/context-builders/personas/persona-memory.js';

const MOVED_MONEY_DOMAINS = ['daily-spending', 'budgeting', 'bill-management'] as const;

interface MinimalManifest {
  readonly id: string;
  readonly role: {
    readonly domains: readonly string[];
  };
}

function readManifest(personaId: string): MinimalManifest {
  const path = resolve(process.cwd(), 'src/personas/bundles', personaId, 'persona.manifest.json');
  return JSON.parse(readFileSync(path, 'utf8')) as MinimalManifest;
}

describe('W4: Maya -> Peter money domain and BUDGETER alias migration', () => {
  it('moves daily-spending, budgeting, and bill-management from maya-santos to peter-john', () => {
    const maya = readManifest('maya-santos');
    const peter = readManifest('peter-john');

    for (const domain of MOVED_MONEY_DOMAINS) {
      expect(maya.role.domains).not.toContain(domain);
      expect(peter.role.domains).toContain(domain);
    }
  });

  it('routes BUDGETER and budget aliases to peter-john while preserving Maya as HABITS_COACH', () => {
    expect(CANONICAL_IDS.BUDGETER).toBe('peter-john');
    expect(CANONICAL_IDS.HABITS_COACH).toBe('maya-santos');
    expect(ALL_CANONICAL_IDS).toHaveLength(9);
    expect(new Set(ALL_CANONICAL_IDS).size).toBe(9);

    expect(toCanonical('budget')).toBe('peter-john');
    expect(toCanonical('budgeter')).toBe('peter-john');
    expect(toCanonical('budgeting')).toBe('peter-john');
    expect(toCanonical('debt')).toBe('peter-john');
    expect(toCanonical('debt-counselor')).toBe('peter-john');

    expect(toCanonical('maya-santos')).toBe('maya-santos');
    expect(toCanonical('habits-coach')).toBe('maya-santos');
    expect(toCanonical('spend-save')).toBe('maya-santos');

    expect(normalizePersonaId(CANONICAL_IDS.BUDGETER)).toBe('peter');
    expect(normalizePersonaId('budgeting')).toBe('peter');
    expect(normalizePersonaId(CANONICAL_IDS.HABITS_COACH)).toBe('maya');
  });
});
