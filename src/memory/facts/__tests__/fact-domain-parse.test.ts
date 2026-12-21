import { describe, expect, it } from 'vitest';
import { toClaim, toFact, toFactV1 } from '../fact.js';

const T0 = '2026-10-01T12:00:00.000Z';

const v1Doc = {
  v: 1,
  subjectId: 'person:sam-rivera',
  attribute: 'health_note',
  value: 'sleeps badly',
  validFrom: null,
  validTo: null,
  learnedAt: T0,
  retiredAt: null,
  supersededBy: null,
  sourceEpisodeId: 'ep-101',
  source: 'after_call',
  provenance: 'user_said',
  confidence: 0.9,
  sensitive: false,
  forgottenAt: null,
  lastConfirmedAt: T0,
};

/** A stored v2 document, built by upcasting the v1 fixture and dropping the id. */
function v2Doc(): Record<string, unknown> {
  const claim = toClaim('f1', v1Doc);
  if (!claim) throw new Error('expected the v1 fixture to upcast');
  const { id: _id, ...stored } = claim;
  return stored;
}

describe('strict fact parsers accept an optional domain', () => {
  it('v1: a document without a domain still parses, with no domain key', () => {
    const fact = toFactV1('f1', v1Doc);
    expect(fact).not.toBeNull();
    expect(fact && 'domain' in fact).toBe(false);
  });

  it('v1: a known domain is kept, and the v2 upcast carries it', () => {
    const doc = { ...v1Doc, domain: 'health' };
    expect(toFactV1('f1', doc)?.domain).toBe('health');
    expect(toClaim('f1', doc)?.domain).toBe('health');
    expect(toFact('f1', doc)?.domain).toBe('health');
  });

  it('v1: the fail-closed bucket parses', () => {
    expect(toFactV1('f1', { ...v1Doc, domain: 'unclassified' })?.domain).toBe('unclassified');
  });

  it('v1: an unknown or non-string domain rejects the whole document', () => {
    expect(toFactV1('f1', { ...v1Doc, domain: 'finance' })).toBeNull();
    expect(toFactV1('f1', { ...v1Doc, domain: 3 })).toBeNull();
    expect(toFactV1('f1', { ...v1Doc, domain: null })).toBeNull();
  });

  it('v2: a known domain round-trips through toClaim', () => {
    const doc = { ...v2Doc(), domain: 'money' };
    expect(toClaim('f1', doc)?.domain).toBe('money');
    expect(toFact('f1', doc)?.domain).toBe('money');
  });

  it('v2: an unknown domain rejects the whole document', () => {
    expect(toClaim('f1', v2Doc())).not.toBeNull();
    expect(toClaim('f1', { ...v2Doc(), domain: 'finance' })).toBeNull();
    expect(toClaim('f1', { ...v2Doc(), domain: 'General' })).toBeNull();
  });

  it('other unknown keys are still refused on both versions', () => {
    expect(toFactV1('f1', { ...v1Doc, domains: 'health' })).toBeNull();
    expect(toClaim('f1', { ...v2Doc(), domains: 'health' })).toBeNull();
  });
});
