/**
 * findContactForTelephony, the call reader with CONTACT_SAVE_ON_YES off: a number captured in
 * conversation lands in the entity's attributes.phone only ("call my mom" then asked for a
 * number Ferni already had). A saved contact.phone still wins. Storage is mocked; every number
 * is fictional.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@google-cloud/firestore', () => ({
  Firestore: class {
    collection() {
      return { doc: () => ({ get: async () => ({ exists: false }) }) };
    }
  },
}));
const storage = vi.hoisted(() => ({
  findEntityByAlias: vi.fn(),
  searchEntities: vi.fn(async () => []),
}));
vi.mock('../storage.js', async (real) => ({ ...(await real<object>()), ...storage }));

import {
  findContactForTelephony,
  initializeEntityStore,
  isEntityStoreReady,
} from '../integration.js';

const mom = (contact?: { phone?: string }, attributes: Record<string, unknown> = {}) => ({
  id: 'mom-ent',
  type: 'person',
  canonicalName: 'Mom',
  specificRelation: 'mom',
  ...(contact && { contact }),
  attributes: { _type: 'person', relationship: 'mom', ...attributes },
});

beforeAll(async () => {
  await initializeEntityStore();
});
beforeEach(() => storage.findEntityByAlias.mockReset());

it('the entity store is ready (else every row below reads null for the wrong reason)', () => {
  expect(isEntityStoreReady()).toBe(true);
});

describe('findContactForTelephony', () => {
  it('T1 a number held only in attributes.phone is callable', async () => {
    storage.findEntityByAlias.mockResolvedValue(mom(undefined, { phone: ' +18015550155 ' }));
    expect(await findContactForTelephony('u-1', 'my mom')).toEqual({
      name: 'Mom',
      phone: '+18015550155',
      relationship: 'mom',
    });
  });

  it('T2 a saved contact.phone wins over a different attributes.phone', async () => {
    storage.findEntityByAlias.mockResolvedValue(
      mom({ phone: '+18015550142' }, { phone: '+18015550199' })
    );
    expect(await findContactForTelephony('u-1', 'my mom')).toMatchObject({
      phone: '+18015550142',
    });
  });

  it('T3 no number anywhere (or a blank one) is still no contact', async () => {
    storage.findEntityByAlias.mockResolvedValueOnce(mom());
    expect(await findContactForTelephony('u-1', 'my mom')).toBeNull();
    storage.findEntityByAlias.mockResolvedValueOnce(mom({ phone: '' }, { phone: '  ' }));
    expect(await findContactForTelephony('u-1', 'my mom')).toBeNull();
  });
});
