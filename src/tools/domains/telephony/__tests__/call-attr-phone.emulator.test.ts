/**
 * "Call my mom" with CONTACT_SAVE_ON_YES off, on the Firestore emulator: the real entity store
 * and the real findContact (call-on-behalf.ts). A number captured in conversation lands in the
 * person entity's attributes.phone only; the call must still find it, but only when no saved
 * number exists: contact.phone, then the legacy saved contact, then attributes.phone (owner
 * ruling 2026-12-15, #5240). Reads only: nothing is written. Every number is fictional.
 *
 * Needs FIRESTORE_EMULATOR_HOST; skips without it.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/data-layer/hooks/contacts-hooks.js', () => ({
  onContactChange: async () => undefined,
  onContactInteractionChange: async () => undefined,
}));
vi.mock('../../../../services/global-services.js', () => ({ getGlobalServicesSync: () => null }));

process.env.GCLOUD_PROJECT ??= 'demo-call-attr-phone';
const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;

import { Firestore } from '@google-cloud/firestore';
import { clearAllEntityCaches } from '../../../../memory/entity-store/entity-cache.js';
import { initializeEntityStore } from '../../../../memory/entity-store/integration.js';
import { findContact } from '../call-on-behalf.js';

// Dynamic, as the folder's other tests do: the lint rule bans static deep imports of services.
const { clearCache } =
  await import('../../../../services/contacts/contact-relationship-service.js');

const db = new Firestore({ projectId: process.env.GCLOUD_PROJECT });
let n = 0;
const uid = () => `cap-${Date.now().toString(36)}-${n++}`;
const entities = (u: string) => db.collection('entity_store').doc(u).collection('entities');
const stored = async (u: string) =>
  JSON.stringify((await entities(u).get()).docs.map((d) => d.data()));

/** Mom as the conversation captures her: the number (if any) in attributes, not contact. */
async function seedMom(u: string, attrPhone: string, contactPhone?: string) {
  await entities(u)
    .doc('mom-ent')
    .set({
      id: 'mom-ent',
      userId: u,
      type: 'person',
      canonicalName: 'Mom',
      aliases: ['mom', 'my mom'],
      specificRelation: 'mom',
      relationship: 'family',
      salience: 0.5,
      attributes: { _type: 'person', relationship: 'mom', phone: attrPhone },
      ...(contactPhone && { contact: { phone: contactPhone } }),
    });
  clearCache();
  clearAllEntityCaches();
}

/** Mom saved the legacy way (contact_relationships), with her own number. */
async function seedLegacyMom(u: string, phone: string) {
  const at = new Date();
  await db
    .collection('contact_relationships')
    .doc(`${u}-mom`)
    .set({
      id: `${u}-mom`,
      userId: u,
      contactId: phone,
      name: 'Mom',
      phone,
      relationship: 'family',
      notes: 'my mom',
      topics: [],
      recentContext: [],
      interactionCount: 0,
      firstInteraction: at,
      createdAt: at,
      updatedAt: at,
    });
  clearCache();
}

beforeAll(async () => {
  if (emulator) await initializeEntityStore();
});
beforeEach(() => {
  vi.stubEnv('CONTACT_SAVE_ON_YES', '');
  vi.stubEnv('CONTACT_PICK_V2', '');
});

describe.skipIf(!emulator)(
  'findContact, CONTACT_SAVE_ON_YES off, entity store on the emulator',
  () => {
    it('T1 a number held only in attributes.phone is the one called', async () => {
      const u = uid();
      await seedMom(u, '+18015550155');
      const before = await stored(u);
      expect(await findContact('my mom', u)).toMatchObject({ name: 'Mom', phone: '+18015550155' });
      expect(await stored(u)).toBe(before);
    });

    it('T2 a saved contact.phone wins over a different attributes.phone', async () => {
      const u = uid();
      await seedMom(u, '+18015550199', '+18015550142');
      const before = await stored(u);
      expect(await findContact('my mom', u)).toMatchObject({ phone: '+18015550142' });
      expect(await stored(u)).toBe(before);
    });

    it('T4 a legacy saved number wins over a different attributes.phone', async () => {
      const u = uid();
      await seedMom(u, '+18015550155');
      await seedLegacyMom(u, '+18015550177');
      const before = await stored(u);
      expect(await findContact('my mom', u)).toMatchObject({ phone: '+18015550177' });
      expect(await stored(u)).toBe(before);
    });

    it('T3 no number anywhere: no number to call', async () => {
      const u = uid();
      await seedMom(u, '');
      const found = await findContact('my mom', u);
      expect(found && 'phone' in found ? found.phone : '').toBe('');
    });
  }
);
