/**
 * A sponsored identity's display name is a person's name: the service logs a stand-in for it
 * (whether one was given and its length), never the name itself (#4978, #4590). Each call runs
 * for real against an in-memory Firestore with a fictional name.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const calls: Array<{ level: string; fields: unknown }> = [];
  const docs = new Map<string, Record<string, unknown>>();
  const ref = (c: string, id: string) => ({
    id,
    get: async () => ({ id, exists: docs.has(`${c}/${id}`), data: () => docs.get(`${c}/${id}`) }),
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? docs.get(`${c}/${id}`) : undefined;
      docs.set(`${c}/${id}`, { ...prev, ...data });
    },
    delete: async () => void docs.delete(`${c}/${id}`),
  });
  const db = { collection: (c: string) => ({ doc: (id: string) => ref(c, id) }) };
  return { calls, docs, db };
});

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (fields: unknown): void => {
      h.calls.push({ level, fields });
    };
  const logger = {
    trace: record('trace'),
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    fatal: record('fatal'),
    child: () => logger,
  };
  return { ...real, getLogger: () => logger, createLogger: () => logger };
});
vi.mock('../../../utils/firebase-admin-app.js', () => ({ getAdminFirestore: () => h.db }));
vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => h.db,
}));

const svc = await import('../sponsored-identity.js');

const NAME = 'Quillon Marsh';
const SPONSOR = 'riley-test-01';

async function friend(): Promise<string> {
  const identity = await svc.createSponsoredIdentity(SPONSOR, {
    displayName: NAME,
    relationship: 'friend',
    phoneNumber: '+12025550133',
  });
  return identity.id;
}

beforeEach(() => {
  h.docs.clear();
  svc.clearCaches();
  h.calls.length = 0;
});

describe('sponsored identity: no display name in its logs (#4978)', () => {
  it.each([
    ['revokeSponsoredIdentity', async () => svc.revokeSponsoredIdentity(await friend(), SPONSOR)],
    ['deleteSponsoredIdentity', async () => svc.deleteSponsoredIdentity(await friend(), SPONSOR)],
    ['recordCall', async () => svc.recordCall(await friend(), 12)],
    ['startPhoneVoiceEnrollment', async () => svc.startPhoneVoiceEnrollment(await friend())],
    ['createSelfRegisteredIdentity', () => svc.createSelfRegisteredIdentity('+12025550155', NAME)],
    [
      'approveSelfRegisteredIdentity',
      async () => {
        const pending = await svc.createSelfRegisteredIdentity('+12025550144', NAME);
        return svc.approveSelfRegisteredIdentity(pending.id, SPONSOR);
      },
    ],
  ])('%s logs hadName and nameLength, never the name', async (_fn, run) => {
    await run();
    expect(h.calls.length).toBeGreaterThan(0);
    for (const c of h.calls) expect(JSON.stringify(c.fields)).not.toContain(NAME);
    expect(h.calls.map((c) => c.fields)).toContainEqual(
      expect.objectContaining({ hadName: true, nameLength: NAME.length })
    );
  });
});
