import { describe, expect, it } from 'vitest';

import { ONTOLOGY_DOMAINS, type OntologyDomain } from '../fact-domain.js';
import {
  PERSONA_VISIBILITY_MATRIX,
  VISIBILITY_PERSONA_IDS,
  canPersonaReadDomain,
  filterVisibleRecords,
  getPersonaDomainAccess,
  getPersonaVisibilityRule,
  resolveDomainOwnerHint,
  resolveOwnerHintsForDomains,
  type DomainAccess,
  type VisibilityPersonaId,
} from '../persona-visibility.js';

type DomainRow = readonly [
  DomainAccess,
  DomainAccess,
  DomainAccess,
  DomainAccess,
  DomainAccess,
  DomainAccess,
  DomainAccess,
];

const EXPECTED_ROWS: Readonly<Record<VisibilityPersonaId, DomainRow>> = {
  // [general, people, dates, health, money, practice, work]
  ferni: ['R', 'R', 'R', 'L', 'L', 'R', 'R'],
  'maya-santos': ['R', 'NONE', 'NONE', 'R', 'NONE', 'R', 'NONE'],
  'peter-john': ['R', 'NONE', 'NONE', 'NONE', 'R', 'NONE', 'R'],
  'alex-chen': ['R', 'R', 'R', 'NONE', 'NONE', 'NONE', 'R'],
  'jordan-taylor': ['R', 'R', 'R', 'NONE', 'R', 'NONE', 'R'],
  'nayan-patel': ['R', 'L', 'NONE', 'L', 'NONE', 'R', 'NONE'],
  'joel-dickson': ['NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE'],
  'john-bogle': ['NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE'],
  'peter-lynch': ['NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE'],
  seth: ['NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE'],
};

describe('persona-visibility (W2): exhaustive 7-domain x persona matrix pinning', () => {
  it('pins every single one of the 70 (persona x domain) cells and total NONE count', () => {
    expect(Object.keys(PERSONA_VISIBILITY_MATRIX).sort()).toEqual(
      [...VISIBILITY_PERSONA_IDS].sort()
    );

    let totalNoneCells = 0;
    for (const personaId of VISIBILITY_PERSONA_IDS) {
      const rule = getPersonaVisibilityRule(personaId);
      expect(rule).not.toBeNull();
      if (!rule) continue;
      expect(Object.keys(rule.domains).sort()).toEqual([...ONTOLOGY_DOMAINS].sort());

      ONTOLOGY_DOMAINS.forEach((domain: OntologyDomain, idx: number) => {
        const expected = EXPECTED_ROWS[personaId][idx];
        const actual = getPersonaDomainAccess(personaId, domain);
        expect(actual, `${personaId} x ${domain}`).toBe(expected);
        expect(rule.domains[domain], `rule ${personaId} x ${domain}`).toBe(expected);

        if (expected === 'NONE') {
          totalNoneCells += 1;
          expect(canPersonaReadDomain(personaId, domain)).toBe(false);
          expect(canPersonaReadDomain(personaId, domain, { includeLimited: true })).toBe(false);
          expect(canPersonaReadDomain(personaId, domain, { includeLimited: false })).toBe(false);
        } else if (expected === 'L') {
          expect(canPersonaReadDomain(personaId, domain)).toBe(true);
          expect(canPersonaReadDomain(personaId, domain, { includeLimited: false })).toBe(false);
        } else {
          expect(canPersonaReadDomain(personaId, domain)).toBe(true);
          expect(canPersonaReadDomain(personaId, domain, { includeLimited: false })).toBe(true);
        }
      });
    }

    // 4 (maya) + 4 (peter) + 3 (alex) + 2 (jordan) + 3 (nayan) + 28 (4 legends/founder) = 44 NONE cells
    expect(totalNoneCells).toBe(44);
  });

  it('fails closed (NONE) for any unknown persona, unknown domain, or prototype key', () => {
    const unknownPersonas = [
      '',
      'unknown-agent',
      'custom_123',
      '__proto__',
      'constructor',
      'toString',
    ];
    for (const persona of unknownPersonas) {
      expect(getPersonaVisibilityRule(persona)).toBeNull();
      for (const domain of ONTOLOGY_DOMAINS) {
        expect(getPersonaDomainAccess(persona, domain)).toBe('NONE');
        expect(canPersonaReadDomain(persona, domain)).toBe(false);
      }
    }

    const unknownDomains = ['', 'secrets', 'medical', '__proto__', 'constructor'];
    for (const domain of unknownDomains) {
      expect(getPersonaDomainAccess('ferni', domain)).toBe('NONE');
      expect(canPersonaReadDomain('ferni', domain)).toBe(false);
    }

    const filtered = filterVisibleRecords('ferni', [{ id: 'no-domain', value: 'opaque' }]);
    expect(filtered.visible).toHaveLength(0);
    expect(filtered.withheldCount).toBe(1);
  });

  it('resolves content-free owner hints without leaking any forbidden fact values or entities', () => {
    expect(resolveDomainOwnerHint('health', 'alex-chen')?.ownerPersonaId).toBe('maya-santos');
    expect(resolveDomainOwnerHint('money', 'maya-santos')?.ownerPersonaId).toBe('peter-john');
    expect(resolveDomainOwnerHint('practice', 'peter-john')?.ownerPersonaId).toBe('nayan-patel');
    expect(resolveDomainOwnerHint('work', 'maya-santos')?.ownerPersonaId).toBe('alex-chen');
    expect(resolveDomainOwnerHint('dates', 'maya-santos')?.ownerPersonaId).toBe('jordan-taylor');
    expect(resolveDomainOwnerHint('health', 'maya-santos')).toBeNull();
    expect(resolveDomainOwnerHint('unknown_domain')).toBeNull();

    const hints = resolveOwnerHintsForDomains(['health', 'money', 'health'], 'alex-chen');
    expect(hints.map((h) => h.ownerPersonaId)).toEqual(['maya-santos', 'peter-john']);
    const serialized = JSON.stringify(hints);
    expect(serialized).not.toContain('Sam Rivera');
    expect(serialized).not.toContain('$14,200');
    expect(serialized).not.toContain('Biscuit');
  });
});
