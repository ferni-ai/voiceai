/**
 * Privacy & security rules tests for `firestore.rules` (AD-08 / PR-W0-09):
 * - `/developer_oauth_tokens/{tokenId}`: locked to `allow read, write: if false;` (Admin SDK only)
 * - `/users/{userId}`: owner read only (`allow read: if isOwner(userId); allow write: if false;`)
 * - Subcollections under `/users/{userId}`: denied by default-deny rule
 *
 * Always runs static parser/contract checks against `firestore.rules`.
 * When `FIRESTORE_EMULATOR_HOST` is set (e.g. via `firebase emulators:exec --only firestore`),
 * also executes live rule evaluations against the Firestore Rules emulator REST API.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const RULES_PATH = resolve(process.env.FIRESTORE_RULES_PATH ?? 'firestore.rules');
const rulesText = readFileSync(RULES_PATH, 'utf8');

interface AllowRule {
  ops: string[];
  cond: string;
}

interface MatchBlock {
  rawBody: string;
  strippedBody: string;
  allows: AllowRule[];
  nestedMatches: string[];
}

/** Extracts the brace-balanced body of a `match <pathExpr> { ... }` block. */
function extractMatchBlock(source: string, headerPattern: RegExp): MatchBlock | null {
  const head = headerPattern.exec(source);
  if (!head) return null;

  let depth = 1;
  let i = head.index + head[0].length;
  const start = i;
  for (; i < source.length && depth > 0; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') depth--;
  }
  if (depth !== 0) return null;

  const rawBody = source.slice(start, i - 1);
  const strippedBody = rawBody
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const allows = [...strippedBody.matchAll(/allow ([a-z, ]+?)\s*:\s*if (.+?);/g)].map((m) => ({
    ops: m[1].split(',').map((s) => s.trim()),
    cond: m[2].trim(),
  }));

  const nestedMatches = [...strippedBody.matchAll(/match\s+([^\s{]+)\s*\{/g)].map((m) => m[1]);

  return { rawBody, strippedBody, allows, nestedMatches };
}

function grantsOperation(
  rule: AllowRule,
  op: 'get' | 'list' | 'create' | 'update' | 'delete'
): boolean {
  const group = op === 'get' || op === 'list' ? 'read' : 'write';
  return rule.ops.includes(op) || rule.ops.includes(group);
}

function requireMatchBlock(source: string, headerPattern: RegExp, label: string): MatchBlock {
  const block = extractMatchBlock(source, headerPattern);
  if (!block) {
    throw new Error(`Expected match block ${label} in ${RULES_PATH}`);
  }
  return block;
}

describe(`firestore.rules privacy hardening static contracts (${RULES_PATH})`, () => {
  it('defines isSignedIn() and isOwner(userId) helpers safely', () => {
    const normalized = rulesText.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ');
    expect(normalized).toContain('function isSignedIn() { return request.auth != null; }');
    expect(normalized).toContain(
      'function isOwner(userId) { return isSignedIn() && request.auth.uid == userId; }'
    );
  });

  it('locks /developer_oauth_tokens/{tokenId} to allow read, write: if false with no nested matches', () => {
    const block = requireMatchBlock(
      rulesText,
      /match \/developer_oauth_tokens\/\{[^}]+\}\s*\{/,
      '/developer_oauth_tokens/{tokenId}'
    );
    expect(block.nestedMatches).toEqual([]);
    expect(block.allows).toEqual([{ ops: ['read', 'write'], cond: 'false' }]);
  });

  it('restricts /users/{userId} to owner read only and denies all client writes', () => {
    const block = requireMatchBlock(rulesText, /match \/users\/\{userId\}\s*\{/, '/users/{userId}');
    expect(block.nestedMatches).toEqual([]);
    expect(block.allows).toEqual([
      { ops: ['read'], cond: 'isOwner(userId)' },
      { ops: ['write'], cond: 'false' },
    ]);

    const writeAllows = block.allows.filter((a) =>
      (['create', 'update', 'delete'] as const).some((op) => grantsOperation(a, op))
    );
    expect(writeAllows.every((a) => a.cond === 'false')).toBe(true);
  });

  it('has no duplicate or wildcard /users/ or /developer_oauth_tokens/ match blocks', () => {
    const userMatches = [...rulesText.matchAll(/match \/users\/[^\s]+(?=\s*\{)/g)].map((m) => m[0]);
    expect(userMatches).toEqual(['match /users/{userId}']);

    const tokenMatches = [
      ...rulesText.matchAll(/match \/developer_oauth_tokens\/[^\s]+(?=\s*\{)/g),
    ].map((m) => m[0]);
    expect(tokenMatches).toEqual(['match /developer_oauth_tokens/{tokenId}']);
  });

  it('retains default-deny catch-all rule at the document root', () => {
    const block = requireMatchBlock(rulesText, /match \/\{document=\*\*\}\s*\{/, '/{document=**}');
    expect(block.allows).toEqual([{ ops: ['read', 'write'], cond: 'false' }]);
  });
});

// ============================================================================
// LIVE FIRESTORE RULES EMULATOR TESTS
// ============================================================================

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-test';
const DATABASE = process.env.FIRESTORE_RULES_TEST_DB || '(default)';
const BASE_URL = EMULATOR_HOST
  ? `http://${EMULATOR_HOST}/v1/projects/${PROJECT}/databases/${DATABASE}/documents`
  : '';
const RUN_ID = `r${Date.now().toString(36)}`;

function base64Url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function unsignedJwt(
  uid: string,
  provider = 'custom',
  claims: Record<string, unknown> = {}
): string {
  const now = Math.floor(Date.now() / 1000);
  return `${base64Url({ alg: 'none', typ: 'JWT' })}.${base64Url({
    sub: uid,
    user_id: uid,
    aud: PROJECT,
    iss: `https://securetoken.google.com/${PROJECT}`,
    iat: now,
    exp: now + 3600,
    auth_time: now,
    firebase: { sign_in_provider: provider },
    ...claims,
  })}.`;
}

type Actor = 'adminSdk' | 'unauth' | 'anon' | 'u1' | 'u2' | 'pub1' | 'adminClaim' | 'serviceClaim';

function authHeaderFor(actor: Actor): string | undefined {
  switch (actor) {
    case 'adminSdk':
      return 'Bearer owner';
    case 'unauth':
      return undefined;
    case 'anon':
      return `Bearer ${unsignedJwt('anon1', 'anonymous')}`;
    case 'u1':
      return `Bearer ${unsignedJwt('u1')}`;
    case 'u2':
      return `Bearer ${unsignedJwt('u2')}`;
    case 'pub1':
      return `Bearer ${unsignedJwt('pub1')}`;
    case 'adminClaim':
      return `Bearer ${unsignedJwt('ops-admin', 'custom', { admin: true })}`;
    case 'serviceClaim':
      return `Bearer ${unsignedJwt('svc-acct', 'custom', { service_account: true })}`;
  }
}

type JsonValue = string | number | boolean | { [k: string]: JsonValue };

function toFirestoreValue(value: JsonValue): unknown {
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return { integerValue: String(value) };
  if (typeof value === 'string') return { stringValue: value };
  return {
    mapValue: {
      fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toFirestoreValue(v)])),
    },
  };
}

async function firestoreRequest(
  actor: Actor,
  method: 'GET' | 'PATCH' | 'DELETE',
  docPath: string,
  data?: Record<string, JsonValue>,
  opts: { mask?: string[]; mustNotExist?: boolean } = {}
): Promise<number> {
  const query = new URLSearchParams();
  for (const field of opts.mask ?? []) {
    query.append('updateMask.fieldPaths', field);
  }
  if (opts.mustNotExist) {
    query.set('currentDocument.exists', 'false');
  }
  const qs = query.toString() ? `?${query}` : '';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const auth = authHeaderFor(actor);
  if (auth) {
    headers.Authorization = auth;
  }

  const response = await fetch(`${BASE_URL}/${docPath}${qs}`, {
    method,
    headers,
    body: data
      ? JSON.stringify({
          fields: Object.fromEntries(
            Object.entries(data).map(([k, v]) => [k, toFirestoreValue(v)])
          ),
        })
      : undefined,
  });
  await response.text();
  return response.status;
}

const readDoc = (actor: Actor, path: string): Promise<number> =>
  firestoreRequest(actor, 'GET', path);
const createDoc = (actor: Actor, path: string, data: Record<string, JsonValue>): Promise<number> =>
  firestoreRequest(actor, 'PATCH', path, data, { mustNotExist: true });
const updateDoc = (
  actor: Actor,
  path: string,
  data: Record<string, JsonValue>,
  mask: string[]
): Promise<number> => firestoreRequest(actor, 'PATCH', path, data, { mask });
const deleteDoc = (actor: Actor, path: string): Promise<number> =>
  firestoreRequest(actor, 'DELETE', path);

describe.skipIf(!EMULATOR_HOST)('firestore.rules privacy hardening (Firestore emulator)', () => {
  const tokenDoc = `developer_oauth_tokens/${RUN_ID}-tok1`;
  const user1Doc = `users/u1`;
  const user2Doc = `users/u2`;
  const user1SubDoc = `users/u1/private_notes/${RUN_ID}-n1`;

  beforeAll(async () => {
    expect(
      await firestoreRequest('adminSdk', 'PATCH', tokenDoc, {
        userId: 'u1',
        publisherId: 'pub1',
        accessToken: 'enc:secret-access-token',
        refreshToken: 'enc:secret-refresh-token',
      }),
      `seed ${tokenDoc}`
    ).toBe(200);

    expect(
      await firestoreRequest('adminSdk', 'PATCH', user1Doc, {
        displayName: 'Alice',
        email: 'alice@example.com',
      }),
      `seed ${user1Doc}`
    ).toBe(200);

    expect(
      await firestoreRequest('adminSdk', 'PATCH', user2Doc, {
        displayName: 'Bob',
        email: 'bob@example.com',
      }),
      `seed ${user2Doc}`
    ).toBe(200);

    expect(
      await firestoreRequest('adminSdk', 'PATCH', user1SubDoc, {
        note: 'nested private data',
      }),
      `seed ${user1SubDoc}`
    ).toBe(200);
  });

  describe('/developer_oauth_tokens/{tokenId}', () => {
    it('denies read (get and list) to owner, publisher, other user, admin/service claims, and unauthenticated clients', async () => {
      const deniedActors: Actor[] = [
        'u1',
        'pub1',
        'u2',
        'anon',
        'adminClaim',
        'serviceClaim',
        'unauth',
      ];
      await Promise.all(
        deniedActors.map(async (actor) => {
          expect(await readDoc(actor, tokenDoc), `get by ${actor}`).toBe(403);
          expect(await readDoc(actor, 'developer_oauth_tokens'), `list by ${actor}`).toBe(403);
        })
      );
    });

    it('denies create, update, and delete to all clients including owner, publisher, admin/service claims, and unauthenticated', async () => {
      const deniedActors: Actor[] = [
        'u1',
        'pub1',
        'u2',
        'anon',
        'adminClaim',
        'serviceClaim',
        'unauth',
      ];
      await Promise.all(
        deniedActors.map(async (actor) => {
          expect(
            await createDoc(actor, `developer_oauth_tokens/${RUN_ID}-new-${actor}`, {
              userId: 'u1',
              publisherId: 'pub1',
              accessToken: 'forged',
            }),
            `create by ${actor}`
          ).toBe(403);

          expect(
            await updateDoc(actor, tokenDoc, { accessToken: 'tampered' }, ['accessToken']),
            `update by ${actor}`
          ).toBe(403);

          expect(await deleteDoc(actor, tokenDoc), `delete by ${actor}`).toBe(403);
        })
      );
    });

    it('allows Admin SDK (server) read and write (control check)', async () => {
      expect(await readDoc('adminSdk', tokenDoc)).toBe(200);
      expect(
        await updateDoc('adminSdk', tokenDoc, { accessToken: 'enc:rotated-token' }, ['accessToken'])
      ).toBe(200);
    });
  });

  describe('/users/{userId}', () => {
    it('allows authenticated owner to read their own /users/{userId} document', async () => {
      expect(await readDoc('u1', user1Doc)).toBe(200);
      expect(await readDoc('u2', user2Doc)).toBe(200);
    });

    it('denies other authenticated users, anonymous users, and unauthenticated clients from reading /users/{userId}', async () => {
      expect(await readDoc('u2', user1Doc)).toBe(403);
      expect(await readDoc('u1', user2Doc)).toBe(403);
      expect(await readDoc('anon', user1Doc)).toBe(403);
      expect(await readDoc('unauth', user1Doc)).toBe(403);
      expect(await readDoc('u1', 'users')).toBe(403);
      expect(await readDoc('unauth', 'users')).toBe(403);
    });

    it('denies create, update, and delete to ALL clients including the owner', async () => {
      const deniedActors: Actor[] = ['u1', 'u2', 'anon', 'adminClaim', 'serviceClaim', 'unauth'];
      await Promise.all(
        deniedActors.map(async (actor) => {
          expect(
            await createDoc(actor, `users/${RUN_ID}-forged-${actor}`, {
              displayName: 'Forged',
            }),
            `create by ${actor}`
          ).toBe(403);

          expect(
            await updateDoc(actor, user1Doc, { displayName: 'Tampered' }, ['displayName']),
            `update by ${actor}`
          ).toBe(403);

          expect(await deleteDoc(actor, user1Doc), `delete by ${actor}`).toBe(403);
        })
      );
    });

    it('denies owner from creating their own brand-new /users/{ownUid} doc', async () => {
      expect(await createDoc('pub1', 'users/pub1', { displayName: 'SelfCreated' })).toBe(403);
    });

    it('denies read and write on subcollections under /users/{userId} even for the owner', async () => {
      expect(await readDoc('u1', user1SubDoc)).toBe(403);
      expect(await updateDoc('u1', user1SubDoc, { note: 'tampered' }, ['note'])).toBe(403);
      expect(await createDoc('u1', `users/u1/private_notes/${RUN_ID}-n2`, { note: 'forged' })).toBe(
        403
      );
      expect(await deleteDoc('u1', user1SubDoc)).toBe(403);
    });

    it('allows Admin SDK (server) read and write on /users/{userId} (control check)', async () => {
      expect(await readDoc('adminSdk', user1Doc)).toBe(200);
      expect(
        await updateDoc('adminSdk', user1Doc, { displayName: 'Alice S.' }, ['displayName'])
      ).toBe(200);
    });
  });
});
