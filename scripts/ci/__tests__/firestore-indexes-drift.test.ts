/**
 * The index drift check must pass the real index file against today's prod and
 * dev listings, and fail with "would delete" the moment the file loses something
 * the database has: a TTL policy, a field override, or a composite index.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import {
  computeDrift,
  databasesInFirebaseJson,
  fixtureDir,
  PENDING_INDEXES,
  readListing,
  report,
  UNDECLARABLE_TTLS,
  type IndexFile,
} from '../firestore-indexes-drift.js';

const REPO = join(__dirname, '..', '..', '..');
const indexFile = (): IndexFile =>
  JSON.parse(readFileSync(join(REPO, 'firestore.indexes.json'), 'utf8')) as IndexFile;
const prod = () => readListing(fixtureDir('(default)'));
const dev = () => readListing(fixtureDir('ferni-dev'));
const devAllow = UNDECLARABLE_TTLS['ferni-dev'];
const groupOf = (name: string): string => name.split('/collectionGroups/')[1].split('/')[0];
const prodPending = PENDING_INDEXES['(default)'].indexes;
const devPending = PENDING_INDEXES['ferni-dev'].indexes;

function without(file: IndexFile, group: string, path: string): IndexFile {
  return {
    ...file,
    fieldOverrides: (file.fieldOverrides ?? []).filter(
      (o) => !(o.collectionGroup === group && o.fieldPath === path)
    ),
  };
}

/** The live form of a declared composite: what the database lists once the index is READY. */
function liveForm(spec: IndexFile['indexes'][number], database: string) {
  const suffix = [...spec.fields].reverse().find((f) => f.order)?.order ?? 'ASCENDING';
  return {
    ...spec,
    name: `projects/p/databases/${database}/collectionGroups/${spec.collectionGroup}/indexes/x`,
    queryScope: spec.queryScope ?? 'COLLECTION',
    fields: [...spec.fields, { fieldPath: '__name__', order: suffix }],
  };
}
/** The listing with every declared composite it lacks created, as after a deploy. */
function deployed(listing: ReturnType<typeof prod>, database: string): ReturnType<typeof prod> {
  const lacking = indexFile().indexes.filter(
    (spec) => computeDrift({ indexes: [spec] }, listing).missing.length > 0
  );
  const created = lacking.map((spec) => liveForm(spec, database));
  return { ...listing, composite: [...listing.composite, ...created] as never };
}

describe('firestore index drift', () => {
  it('checks every database firebase.json deploys', () => {
    expect(databasesInFirebaseJson(REPO).map((d) => d.database)).toEqual([
      '(default)',
      'ferni-dev',
    ]);
  });

  it('the repo file deletes nothing in prod; every declared composite is live, it only creates overrides', () => {
    const drift = computeDrift(indexFile(), prod());
    expect(drift.wouldDelete).toEqual([]);
    expect(drift.allowedDelete).toEqual([]);
    const groupOverride = (field: string) =>
      `field override ${field} indexes=[ASCENDING/COLLECTION, DESCENDING/COLLECTION, CONTAINS/COLLECTION, ASCENDING/COLLECTION_GROUP]`;
    expect(drift.wouldCreate).toEqual(
      [
        // AD-04 TTL collection-group overrides + AD-07 family_checkin_calls.id + IM-04 summaries.timestamp
        ...[
          'ceo_blockers.expiresAt',
          'ceo_decisions.expiresAt',
          'ceo_energy.expiresAt',
          'ceo_focus_sessions.expiresAt',
          'ceo_gratitude.expiresAt',
          'ceo_ideas.expiresAt',
          'ceo_journal.expiresAt',
          'ceo_priorities.expiresAt',
          'ceo_reflections.expiresAt',
          'ceo_weekly_reviews.expiresAt',
          'ceo_wins.expiresAt',
          'communication_preferences.expiresAt',
          'embeddings.expiresAt',
          'family_checkin_calls.id',
          'intents.expiresAt',
          'sessions.expiresAt',
          'summaries.timestamp',
          'superhuman_cache.expiresAt',
          'tool_executions.expiresAt',
        ].map(groupOverride),
        'field override memory_vectors.text indexes=[none (exempt)]',
        'field override unified_memories.content indexes=[none (exempt)]',
        'field override vectors.text indexes=[none (exempt)]',
      ].sort()
    );
  });

  it('removing one TTL policy from the file fails the check with "would delete"', () => {
    const before = report(
      '(default)',
      'fixture',
      computeDrift(indexFile(), prod(), {}, prodPending)
    );
    expect(before.ok).toBe(true);

    const after = report(
      '(default)',
      'fixture',
      computeDrift(without(indexFile(), 'insights', 'ttl_date'), prod())
    );
    expect(after.ok).toBe(false);
    expect(after.text).toContain('would delete (1)');
    expect(after.text).toContain('- field override insights.ttl_date [TTL policy]');
  });

  it('setting ttl:false on a prod TTL field counts as a delete', () => {
    const file = indexFile();
    const fieldOverrides = (file.fieldOverrides ?? []).map((o) =>
      o.collectionGroup === 'rate_limits' && o.fieldPath === 'expireAt' ? { ...o, ttl: false } : o
    );
    const drift = computeDrift({ ...file, fieldOverrides }, prod());
    expect(drift.wouldDelete).toHaveLength(1);
    expect(drift.wouldDelete[0]).toMatch(
      /^field override rate_limits\.expireAt .*drops TTL policy$/
    );
  });

  it('dropping an index from an existing override counts as a delete', () => {
    const file = indexFile();
    const fieldOverrides = (file.fieldOverrides ?? []).map((o) =>
      o.collectionGroup === 'support_requests' && o.fieldPath === 'status'
        ? { ...o, indexes: [] }
        : o
    );
    const drift = computeDrift({ ...file, fieldOverrides }, prod());
    expect(drift.wouldDelete).toEqual([
      'field override support_requests.status indexes=[ASCENDING/COLLECTION_GROUP]: drops ASCENDING/COLLECTION_GROUP',
    ]);
  });

  it('removing a composite that prod has fails the check', () => {
    const file = indexFile();
    const gone = file.indexes.find((i) => i.collectionGroup === 'waitlist');
    expect(gone).toBeDefined();
    const drift = computeDrift(
      { ...file, indexes: file.indexes.filter((i) => i !== gone) },
      prod()
    );
    expect(drift.wouldDelete).toHaveLength(1);
    expect(drift.wouldDelete[0]).toMatch(/^composite waitlist /);
  });

  it('dev deletes nothing undeclared and gains every TTL policy prod has', () => {
    const drift = computeDrift(indexFile(), dev(), devAllow);
    expect(drift.wouldDelete).toEqual([]);
    expect(drift.staleAllow).toEqual([]);
    expect(drift.allowedDelete).toHaveLength(14);
    const prodTtls = prod().ttls.map((f) =>
      f.name.split('/collectionGroups/')[1].replace('/fields/', '.')
    );
    expect(prodTtls).toHaveLength(21);
    // Each prod policy is either already on dev or one the next dev deploy adds.
    const devTtls = new Set(
      dev().ttls.map((f) => f.name.split('/collectionGroups/')[1].replace('/fields/', '.'))
    );
    for (const ttl of prodTtls)
      expect(
        devTtls.has(ttl) ||
          drift.wouldCreate.some((c) => c.startsWith(`field override ${ttl} [TTL policy]`))
      ).toBe(true);
  });

  it('without the allow-list, dev fails on its 14 dev-only TTL policies', () => {
    const drift = computeDrift(indexFile(), dev());
    expect(drift.wouldDelete).toHaveLength(14);
    expect(report('ferni-dev', 'fixture', drift).ok).toBe(false);
  });

  it('the dev allow-list never excuses a prod delete', () => {
    // Prod has rate_limits.expireAt; allowing that key on dev must not hide prod losing it.
    const drift = computeDrift(without(indexFile(), 'rate_limits', 'expireAt'), prod(), devAllow);
    expect(drift.wouldDelete).toEqual([
      'field override rate_limits.expireAt [TTL policy] indexes=[ASCENDING/COLLECTION, DESCENDING/COLLECTION, CONTAINS/COLLECTION]',
    ]);
    // ...and every dev-only entry is stale against prod, which has none of them.
    expect(drift.staleAllow).toHaveLength(14);
  });

  it('an allow-list entry whose offset no longer matches the listing fails', () => {
    const listing = dev();
    listing.ttls = listing.ttls.map((f) =>
      f.name.endsWith('/health_checks/fields/timestamp')
        ? { ...f, ttlConfig: { state: 'ACTIVE', expirationOffset: '86400s' } }
        : f
    );
    const out = report('ferni-dev', 'fixture', computeDrift(indexFile(), listing, devAllow));
    expect(out.ok).toBe(false);
    expect(out.text).toContain('would delete (1)');
    expect(out.text).toContain('- field override health_checks.timestamp [TTL policy]');
    expect(out.text).toContain('! health_checks.timestamp offset=2592000s');
  });

  it('an allow-list entry for a policy that is gone fails', () => {
    const listing = dev();
    listing.ttls = listing.ttls.filter((f) => !f.name.endsWith('/security_events/fields/expireAt'));
    const out = report('ferni-dev', 'fixture', computeDrift(indexFile(), listing, devAllow));
    expect(out.ok).toBe(false);
    expect(out.text).toContain('! security_events.expireAt offset=none');
  });
});

describe('declared but not live (#4609)', () => {
  // Every declared composite is live now (2026-12-28), so these tests take two out of the
  // listing to stand for a gap: the paradoxes and life-chapters lists (one composite each).
  const GAP_GROUPS = ['paradoxes', 'life_chapters'];
  const gapped = (listing: ReturnType<typeof prod>): ReturnType<typeof prod> => ({
    ...listing,
    composite: listing.composite.filter((c) => !GAP_GROUPS.includes(groupOf(c.name))),
  });
  const gap = computeDrift(indexFile(), gapped(prod()), {}, []).missing;

  it('the listing gap is the two composites taken out', () => {
    expect(gap).toEqual([
      'composite life_chapters (COLLECTION): status ASCENDING, startDate DESCENDING',
      'composite paradoxes (COLLECTION): status ASCENDING, recordedAt DESCENDING',
    ]);
  });

  it('nothing is pending: every declared composite is live in both databases', () => {
    expect([prodPending, devPending]).toEqual([[], []]);
    expect(computeDrift(indexFile(), prod(), {}, prodPending).missing).toEqual([]);
    expect(computeDrift(indexFile(), dev(), devAllow, devPending).missing).toEqual([]);
  });

  it('a declared composite the listing lacks and nothing pends fails, naming each one', () => {
    const drift = computeDrift(indexFile(), gapped(prod()), {}, []);
    expect(drift.missing).toHaveLength(2);
    const out = report('(default)', 'fixture', drift);
    expect(out.ok).toBe(false);
    expect(out.text).toContain(
      'x composite paradoxes (COLLECTION): status ASCENDING, recordedAt DESCENDING'
    );
    expect(out.text).toContain('FAIL: 2 declared index(es) are not live in (default)');
  });

  it('the same gap on a pending list passes, in prod and in dev', () => {
    const p = computeDrift(indexFile(), gapped(prod()), {}, gap);
    expect([p.missing, p.stalePending]).toEqual([[], []]);
    expect(p.pendingCreates).toHaveLength(2);
    expect(report('(default)', 'fixture', p).ok).toBe(true);
    const d = computeDrift(indexFile(), gapped(dev()), devAllow, gap);
    expect([d.missing, d.stalePending]).toEqual([[], []]);
    expect(report('ferni-dev', 'fixture', d).ok).toBe(true);
  });

  it('a live index the file does not declare still fails with the pending list in place', () => {
    const file = indexFile();
    const gone = file.indexes.find((i) => i.collectionGroup === 'family_checkin_calls');
    expect(gone).toBeDefined();
    const out = report(
      '(default)',
      'fixture',
      computeDrift(
        { ...file, indexes: file.indexes.filter((i) => i !== gone) },
        gapped(prod()),
        {},
        gap
      )
    );
    expect(out.ok).toBe(false);
    expect(out.text).toContain('would delete (1)');
  });

  it('declared and live equal: green with nothing pending', () => {
    const drift = computeDrift(indexFile(), deployed(prod(), '(default)'), {}, []);
    expect(drift.wouldDelete).toEqual([]);
    expect(drift.missing).toEqual([]);
    expect(report('(default)', 'fixture', drift).ok).toBe(true);
  });

  it('a pending entry that is live by now fails as stale, so the list cannot outlive the gap', () => {
    const drift = computeDrift(indexFile(), prod(), {}, gap);
    expect(drift.stalePending).toHaveLength(2);
    const out = report('(default)', 'fixture', drift);
    expect(out.ok).toBe(false);
    expect(out.text).toContain('FAIL: update PENDING_INDEXES');
  });

  it('a pending entry for an index the file no longer declares fails as stale', () => {
    const file = indexFile();
    const only = file.indexes.filter((i) => i.collectionGroup !== 'life_chapters');
    const drift = computeDrift({ ...file, indexes: only }, gapped(prod()), {}, gap);
    expect(drift.stalePending).toEqual([
      'composite life_chapters (COLLECTION): status ASCENDING, startDate DESCENDING',
    ]);
  });

  it('every pending list has an owner and a database firebase.json deploys', () => {
    const deployedTo = databasesInFirebaseJson(REPO).map((d) => d.database);
    for (const [database, pending] of Object.entries(PENDING_INDEXES)) {
      expect(deployedTo).toContain(database);
      expect(pending.owner).not.toBe('');
      expect(pending.tracking).toMatch(/^#\d+$/);
    }
  });
});
