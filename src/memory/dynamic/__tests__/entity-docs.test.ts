/**
 * entity-docs.ts: how dynamic_entities documents are read. The fake keeps Firestore's rule that
 * orderBy leaves out documents without the field.
 */
import type { CollectionReference } from '@google-cloud/firestore';
import { describe, expect, it } from 'vitest';
import { entityKind, entityName, readEntities } from '../entity-docs.js';
import { fakeFirestore, type FakeRows } from './entity-store-fake.js';

const PATH = 'bogle_users/u1/dynamic_entities';
const entitiesOf = (rows: FakeRows) =>
  fakeFirestore(rows).collection(PATH) as unknown as CollectionReference;
const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`;

describe('readEntities', () => {
  it('reads the newest extractions first and stops at the limit', async () => {
    const rows = {
      [PATH]: [1, 3, 2, 4].map((d) => ({
        id: `e${d}`,
        data: { name: `N${d}`, extractedAt: at(d) },
      })),
    };
    expect((await readEntities(entitiesOf(rows), 3)).map((d) => d.id)).toEqual(['e4', 'e3', 'e2']);
  });

  it('tops a short page up with documents that have no extractedAt, once each', async () => {
    const rows = {
      [PATH]: [
        { id: 'new', data: { name: 'Maya', extractedAt: at(5) } },
        { id: 'old', data: { value: 'Sam' } },
      ],
    };
    expect((await readEntities(entitiesOf(rows), 10)).map((d) => d.id)).toEqual(['new', 'old']);
  });

  it('reads only the named fields when asked', async () => {
    const rows = { [PATH]: [{ id: 'e1', data: { name: 'Maya', type: 'person', attributes: { age: 9 }, extractedAt: at(1) } }] }; // prettier-ignore
    const [doc] = await readEntities(entitiesOf(rows), 5, ['name', 'type']);
    expect(doc?.data()).toEqual({ name: 'Maya', type: 'person' });
  });
});

describe('entityName and entityKind', () => {
  it('names an entity by name, else by the legacy value, trimmed', () => {
    expect(entityName({ name: ' Maya ', value: 'x' })).toBe('Maya');
    expect(entityName({ value: 'Sam' })).toBe('Sam');
    expect(entityName({ name: '  ' })).toBeUndefined();
    expect(entityName({ name: 7 })).toBeUndefined();
  });

  it('reads every case of a type as one kind', () => {
    expect(entityKind('Person ')).toBe('person');
    expect(entityKind('PERSON')).toBe('person');
    expect(entityKind(undefined)).toBe('');
  });
});
