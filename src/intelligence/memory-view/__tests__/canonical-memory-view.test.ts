import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ForgottenTopicsUnreadable, loadKnownView } from '../known.js';
import {
  createFakeFirestore,
  makeKnownStore,
  NOW,
  seedClaim,
  UID,
} from './canonical-firestore-double.js';

describe('MEMORY_VIEW canonical cutover (R7)', () => {
  it('stays byte-identical when MEMORY_VIEW_CANONICAL is off', async () => {
    const db = createFakeFirestore();
    seedClaim(db, 'c_coffee');
    const store = makeKnownStore(db);

    const legacy = await loadKnownView(UID, store, {
      now: NOW,
      env: { MEMORY_VIEW: 'on', MEMORY_VIEW_CANONICAL: 'off', MEMORY_VIEW_PONDERING: 'off' },
    });
    expect(legacy.predictions).toBeUndefined();
    expect(legacy.lifeNow).toEqual([
      {
        id: 'legacy1',
        kind: 'fact',
        text: 'Legacy flat fact',
        source: 'told',
        at: '2026-10-01T00:00:00.000Z',
      },
    ]);
    expect(legacy.preferences).toEqual([]);
  });

  it('reads canonical OntologyClaim v2 + typed predictions with provenance metadata and excludes quarantined/forgotten/retracted', async () => {
    const db = createFakeFirestore();
    seedClaim(db, 'c_coffee');
    seedClaim(db, 'c_mia', {
      subjectId: 'person_mia',
      attribute: 'city',
      value: 'Lives in Portland',
      epistemicState: 'asserted',
    });
    seedClaim(db, 'c_callee', {
      value: 'Callee third-party statement',
      epistemicState: 'quarantined',
      provenanceSpan: {
        speaker: 'callee',
        personaId: null,
        sourceKind: 'voice_turn',
        sessionId: 's_11',
        turnId: null,
        charSpan: null,
        quoteHash: null,
        quotePreview: null,
        externalUri: null,
        utteredAt: '2026-10-02T00:00:00.000Z',
        kind: 'evidence',
      },
    });
    seedClaim(db, 'c_retracted', {
      value: 'Retracted hiking note',
      epistemicState: 'retracted',
      retractedByUser: true,
    });
    seedClaim(db, 'c_forgotten', {
      value: 'Forgotten medical note',
      forgottenAt: '2026-10-03T00:00:00.000Z',
    });
    db.docs.set(`bogle_users/${UID}/ontology_predictions/pred_1`, {
      kind: 'anticipation',
      horizon: 'short_term',
      summary: 'Sam Rivera may want a calm Sunday walk with Biscuit',
      probability: 0.78,
      status: 'active',
      evaluationWindow: { startAt: '2026-10-15T00:00:00.000Z', endAt: '2026-10-20T00:00:00.000Z' },
      createdAt: '2026-10-14T10:00:00.000Z',
      forgottenAt: null,
    });

    const view = await loadKnownView(UID, makeKnownStore(db), {
      now: NOW,
      env: { MEMORY_VIEW: 'on', MEMORY_VIEW_CANONICAL: 'on', MEMORY_VIEW_PONDERING: 'off' },
    });

    expect(view.preferences).toHaveLength(1);
    expect(view.preferences[0]).toMatchObject({
      id: 'c_coffee',
      kind: 'claim',
      provenance: {
        origin: 'caller_said',
        confidence: 0.72,
        validFrom: '2026-10-01T12:00:00.000Z',
        validTo: null,
        status: 'hypothesized',
        scope: ['mornings_only'],
      },
    });
    expect(view.preferences[0]?.provenance?.evidenceSpan?.sessionId).toBe('s_10');
    expect(view.people).toHaveLength(1);
    expect(view.people[0]?.about).toBe('Person Mia');
    expect(view.predictions).toHaveLength(1);
    expect(view.predictions?.[0]).toMatchObject({
      id: 'pred_1',
      kind: 'prediction',
      provenance: {
        origin: 'inferred',
        confidence: 0.78,
        status: 'hypothesized',
        predictionKind: 'anticipation',
        horizon: 'short_term',
      },
    });
    const allIds = [
      ...view.people,
      ...view.lifeNow,
      ...view.dates,
      ...view.preferences,
      ...view.readsYou,
    ].map((i) => i.id);
    expect(allIds).not.toContain('c_callee');
    expect(allIds).not.toContain('c_retracted');
    expect(allIds).not.toContain('c_forgotten');
  });

  it('fails closed when forgotten topics are unreadable in canonical mode', async () => {
    const db = createFakeFirestore();
    const store = makeKnownStore(db);
    store.forgotten = async () => null;
    await expect(
      loadKnownView(UID, store, {
        now: NOW,
        env: { MEMORY_VIEW: 'on', MEMORY_VIEW_CANONICAL: 'on' },
      })
    ).rejects.toThrow(ForgottenTopicsUnreadable);
  });
});

describe('Known HTTP route canonical gating', () => {
  const prevView = process.env.MEMORY_VIEW;
  const prevCanonical = process.env.MEMORY_VIEW_CANONICAL;
  let server: Server;
  let base = '';

  beforeAll(async () => {
    const { handleKnownRoutes } = await import('../../../api/routes/known.js');
    server = createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const handled = await handleKnownRoutes(req, res, url.pathname, url);
      if (!handled) {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => {
      server.listen(0, () => {
        resolve();
      });
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    process.env.MEMORY_VIEW = prevView;
    process.env.MEMORY_VIEW_CANONICAL = prevCanonical;
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  });

  beforeEach(() => {
    process.env.MEMORY_VIEW = 'on';
  });

  it('returns 404 for claim kind when MEMORY_VIEW_CANONICAL is off and validates action when on', async () => {
    const asUser = { 'content-type': 'application/json', 'x-firebase-uid': UID };
    process.env.MEMORY_VIEW_CANONICAL = 'off';
    const resOff = await fetch(`${base}/api/memories/known/claim/c1`, {
      method: 'POST',
      headers: asUser,
      body: JSON.stringify({ action: 'confirm' }),
    });
    expect(resOff.status).toBe(404);

    process.env.MEMORY_VIEW_CANONICAL = 'on';
    const resInvalidAction = await fetch(`${base}/api/memories/known/claim/c1`, {
      method: 'POST',
      headers: asUser,
      body: JSON.stringify({ action: 'bogus_op' }),
    });
    expect(resInvalidAction.status).toBe(400);
  });
});
