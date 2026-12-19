import { describe, expect, it } from 'vitest';
import { createCommand, missingIndexes } from '../index-create-command.js';
import type { ListedIndex } from '../index-needs.js';

const waitlist: ListedIndex = {
  collectionGroup: 'waitlist',
  queryScope: 'COLLECTION',
  fields: [
    { fieldPath: 'status', order: 'ASCENDING' },
    { fieldPath: 'seatExpiresAt', order: 'DESCENDING' },
  ],
};
const activity: ListedIndex = {
  collectionGroup: 'activity',
  queryScope: 'COLLECTION_GROUP',
  fields: [
    { fieldPath: 'subjectKeys', arrayConfig: 'CONTAINS' },
    { fieldPath: 'updatedAt', order: 'DESCENDING' },
  ],
};
const liveWaitlist: ListedIndex = {
  name: 'projects/p/databases/(default)/collectionGroups/waitlist/indexes/abc',
  queryScope: 'COLLECTION',
  fields: [...waitlist.fields, { fieldPath: '__name__', order: 'DESCENDING' }],
  state: 'READY',
};

describe('missingIndexes: declared indexes with no live twin', () => {
  it('drops a declared index that is live (ignoring __name__) and keeps one that is not', () => {
    expect(missingIndexes([waitlist, activity], [liveWaitlist])).toEqual([activity]);
  });

  it('lists a declared index once even when the file repeats it', () => {
    expect(missingIndexes([activity, activity], [])).toEqual([activity]);
  });
});

describe('createCommand: one gcloud create line per index', () => {
  it('names the project, database, group, scope and every field in order', () => {
    expect(createCommand(waitlist, 'johnb-2025', '(default)')).toBe(
      "gcloud firestore indexes composite create --project=johnb-2025 --database='(default)' " +
        '--collection-group=waitlist --query-scope=COLLECTION ' +
        '--field-config=field-path=status,order=ascending ' +
        '--field-config=field-path=seatExpiresAt,order=descending --async'
    );
  });

  it('writes array-contains and vector fields in the shape gcloud takes', () => {
    expect(createCommand(activity, 'p', 'ferni-dev')).toContain(
      '--query-scope=COLLECTION_GROUP --field-config=field-path=subjectKeys,array-config=contains'
    );
    const vector: ListedIndex = {
      collectionGroup: 'memories',
      queryScope: 'COLLECTION',
      fields: [{ fieldPath: 'embedding', vectorConfig: { dimension: 768, flat: {} } }],
    };
    expect(createCommand(vector, 'p', 'ferni-dev')).toContain(
      `--field-config=field-path=embedding,vector-config='{"dimension":"768","flat":"{}"}'`
    );
  });

  it('refuses a field it cannot express rather than printing a wrong index', () => {
    const bad: ListedIndex = {
      collectionGroup: 'x',
      queryScope: 'COLLECTION',
      fields: [{ fieldPath: 'y' }],
    };
    expect(() => createCommand(bad, 'p', 'ferni-dev')).toThrow(
      /no order, arrayConfig or vectorConfig/
    );
  });
});
